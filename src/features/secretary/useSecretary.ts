import { useCallback,useEffect,useRef,useState } from 'react'
import { Platform } from 'react-native'
import { fetch } from 'expo/fetch'
import { useIsFocused } from '@react-navigation/native'
import { useMeetingSession } from '../meetings/session'
import { normalizeBackendUrl,type Connection } from '../../workspace/api'
import { decodeSecretarySnapshot,previewSecretary,type SecretarySnapshot } from './snapshot'
type Result={connection:Connection;attempt:number;snapshot:SecretarySnapshot|null;error:string}
async function request(connection:Connection,signal:AbortSignal,input?:{requestId:string;prompt:string}){
  const base=normalizeBackendUrl(connection.url)
  if(!base||!connection.token)throw Error('Saved connection unavailable.')
  const response=await fetch(base+'/v1/secretary/bridge',{method:input?'POST':'GET',signal,redirect:'error',credentials:'omit',
    headers:{Authorization:'Bearer '+connection.token,Accept:'application/json',...(input&&{'Content-Type':'application/json'})},
    ...(input&&{body:JSON.stringify(input)})})
  if(response.status===401)throw Error('Check your saved private backend connection.')
  if(response.status===404||response.status===405)throw Error('Secretary backend update is not yet available.')
  const value=await response.json()
  if(!response.ok)throw Error(typeof value?.error==='string'&&value.error.length<220?value.error:'Secretary connection unavailable. Refresh before retrying.')
  if(input&&value?.accepted!==input.requestId)throw Error('Request confirmation missing. Retry the same message.')
  const snapshot=decodeSecretarySnapshot(input?value.snapshot:value)
  if(input&&!snapshot.items.some(i=>i.requestId===input.requestId))throw Error('Request not confirmed. Retry the same message.')
  return snapshot
}
export function useSecretary(){
  const {connection,connectionStatus}=useMeetingSession()
  const focused=useIsFocused()
  const [attempt,setAttempt]=useState(0)
  const [result,setResult]=useState<Result|null>(null)
  const [sending,setSending]=useState(false)
  const sendLock=useRef(false)
  const active=useRef<AbortController|null>(null)
  const submission=useRef<AbortController|null>(null)
  const preview=Platform.OS==='web'
  const connected=Platform.OS==='ios'&&connectionStatus==='saved'&&!!connection.token
  const same=connected&&result?.connection.url===connection.url&&result.connection.token===connection.token&&result.connection.cacheId===connection.cacheId
  const visible=preview?previewSecretary:same&&focused?result?.snapshot??null:null
  const refresh=useCallback(()=>setAttempt(n=>n+1),[])
  useEffect(()=>{
    if(!connected||!focused||sendLock.current)return
    const current={url:connection.url,token:connection.token,cacheId:connection.cacheId}
    const controller=new AbortController()
    active.current=controller
    let closed=false
    const timer=setTimeout(()=>controller.abort(),27000)
    void(async()=>{
      try{
        const snapshot=await request(current,controller.signal)
        if(!closed&&active.current===controller&&!controller.signal.aborted)setResult({connection:current,attempt,snapshot,error:''})
      }catch{
        if(!closed&&active.current===controller)setResult(prev=>({connection:current,attempt,snapshot:prev?.connection.token===current.token&&prev.connection.url===current.url&&prev.connection.cacheId===current.cacheId?prev.snapshot:null,error:'Could not refresh Secretary. Displayed results may be outdated.'}))
      }finally{clearTimeout(timer)}
    })()
    return()=>{closed=true;controller.abort();clearTimeout(timer)}
  },[connected,focused,connection.url,connection.token,connection.cacheId,attempt])
  useEffect(()=>{
    if(!connected||!focused||sending||!visible?.pendingCount)return
    const timer=setInterval(refresh,60000)
    return()=>clearInterval(timer)
  },[connected,focused,sending,visible?.pendingCount,refresh])
  useEffect(()=>()=>{submission.current?.abort()},[connection.url,connection.token,connection.cacheId,connected,focused])
  async function send(input:{requestId:string;prompt:string}){
    if(!connected||!focused||sendLock.current)throw Error('Secretary is not connected or is already sending.')
    sendLock.current=true
    active.current?.abort()
    active.current=null
    const controller=new AbortController()
    submission.current=controller
    const current={url:connection.url,token:connection.token,cacheId:connection.cacheId}
    const timer=setTimeout(()=>controller.abort(),27000)
    setSending(true)
    try{
      const snapshot=await request(current,controller.signal,input)
      if(controller.signal.aborted)throw Error('Request confirmation unavailable. Refresh or retry the same message.')
      setResult({connection:current,attempt,snapshot,error:''})
    }finally{clearTimeout(timer);sendLock.current=false;setSending(false)}
  }
  return {preview,connected,loading:connected&&focused&&!sending&&(!same||result?.attempt!==attempt),sending,snapshot:visible,error:preview?'':same?result?.error??'':'',refresh,send}
}
