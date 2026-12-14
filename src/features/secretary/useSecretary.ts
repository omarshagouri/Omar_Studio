import { useEffect,useState } from 'react'
import { Platform } from 'react-native'
import { fetch } from 'expo/fetch'
import { useIsFocused } from '@react-navigation/native'
import { useMeetingSession } from '../meetings/session'
import { normalizeBackendUrl,type Connection } from '../../workspace/api'
import { decodeSecretarySnapshot,previewSecretary,type SecretarySnapshot } from './snapshot'

type Result={connection:Connection;attempt:number;snapshot:SecretarySnapshot|null;error:string}
export function useSecretary(){
  const {connection,connectionStatus}=useMeetingSession()
  const focused=useIsFocused()
  const [attempt,setAttempt]=useState(0)
  const [result,setResult]=useState<Result|null>(null)
  const preview=Platform.OS==='web'
  const connected=Platform.OS==='ios'&&connectionStatus==='saved'&&!!connection.token
  const same=connected&&result?.connection.url===connection.url&&result.connection.token===connection.token&&result.connection.cacheId===connection.cacheId&&result.attempt===attempt
  useEffect(()=>{
    if(!connected||!focused)return
    const current={url:connection.url,token:connection.token,cacheId:connection.cacheId}
    const controller=new AbortController()
    let closed=false
    const timer=setTimeout(()=>controller.abort(),25000)
    void(async()=>{
      try{
        const base=normalizeBackendUrl(current.url)
        if(!base)throw Error('Saved connection unavailable.')
        const response=await fetch(base+'/v1/secretary/snapshot',{method:'GET',signal:controller.signal,redirect:'error',credentials:'omit',headers:{Authorization:'Bearer '+current.token,Accept:'application/json'}})
        if(response.status===401)throw Error('Check the saved private backend connection.')
        if(response.status===404||response.status===405)throw Error('Secretary backend update is not yet available.')
        const value=await response.json()
        if(!response.ok){
          if(value?.code==='not_configured')throw Error('Personal Google authorization is not configured yet.')
          if(value?.code==='scopes'||value?.code==='account'||value?.code==='authorization')throw Error('Personal Google authorization needs attention.')
          throw Error('Personal Google sources unavailable. Try refreshing.')
        }
        const snapshot=decodeSecretarySnapshot(value)
        if(!closed)setResult({connection:current,attempt,snapshot,error:''})
      }catch(error){
        if(!closed)setResult({connection:current,attempt,snapshot:null,error:controller.signal.aborted?'Secretary request timed out.':error instanceof Error?error.message:'Secretary request failed.'})
      }finally{clearTimeout(timer)}
    })()
    return()=>{closed=true;controller.abort();clearTimeout(timer)}
  },[connected,focused,connection.url,connection.token,connection.cacheId,attempt])
  return {preview,connected,loading:connected&&!same,snapshot:preview?previewSecretary:same&&focused?result?.snapshot??null:null,error:preview?'':same?result?.error??'':'',refresh:()=>setAttempt(v=>v+1)}
}
