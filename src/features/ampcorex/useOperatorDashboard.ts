import {useEffect,useState,useCallback} from 'react'
import {AppState,Platform} from 'react-native'
import {useIsFocused} from '@react-navigation/native'
import {fetch} from 'expo/fetch'
import {useMeetingSession} from '../meetings/session'
import {normalizeBackendUrl} from '../../workspace/api'
import {decodeOperator,decodeHealth,type Snapshot,type Health} from './operator'
import {sample,sampleHealth} from './operatorSample'

type State={key:string;attempt:number;snapshot:Snapshot|null;health:Health|null;error:string;healthError:string;loading:boolean}
const blank:State={key:'',attempt:-1,snapshot:null,health:null,error:'',healthError:'',loading:false}
export function useOperatorDashboard(enabled:boolean,showHealth:boolean){
 const {connection,connectionStatus}=useMeetingSession()
 const focused=useIsFocused()
 const preview=Platform.OS==='web'
 const connected=Platform.OS==='ios'&&connectionStatus==='saved'&&!!connection.token
 const [attempt,setAttempt]=useState(0)
 const [state,setState]=useState<State>(blank)
 const refresh=useCallback(()=>setAttempt(n=>n+1),[])
 const key=connected?connection.cacheId+'|'+connection.url+'|'+connection.token:''
 useEffect(()=>{
  if(!enabled||!focused||!connected)return
  let closed=false
  let controller:AbortController|null=null
  let timer:ReturnType<typeof setTimeout>|undefined
  const base=normalizeBackendUrl(connection.url)
  async function update(){
   if(closed||controller||AppState.currentState!=='active')return
   const c=new AbortController();controller=c
   timer=setTimeout(()=>c.abort(),28000)
   setState(prev=>({...prev.key===key?prev:blank,key,attempt,loading:true,error:'',healthError:''}))
   const get=async(section:string)=>{
    if(!base)throw Error('Saved connection unavailable.')
    const r=await fetch(base+'/v1/ampcorex/operator?section='+section,{method:'GET',signal:c.signal,redirect:'error',credentials:'omit',headers:{Authorization:'Bearer '+connection.token,Accept:'application/json'}})
    if(!r.ok)throw Error(r.status===401?'Private access denied.':'Operator source unavailable.')
    return r.json()
   }
   try{
    const result=await Promise.allSettled([get('snapshot').then(decodeOperator),showHealth?get('health').then(decodeHealth):Promise.resolve(null)])
    if(!closed){
     setState(prev=>({key,attempt,loading:false,snapshot:result[0].status==='fulfilled'?result[0].value:prev.key===key?prev.snapshot:null,health:result[1].status==='fulfilled'&&result[1].value?result[1].value:prev.key===key?prev.health:null,error:result[0].status==='rejected'?'Refresh failed. Previous snapshot may be stale.':'',healthError:result[1].status==='rejected'?'Health sample unavailable.':''}))
    }
   }finally{clearTimeout(timer);controller=null}
  }
  void update()
  const app=AppState.addEventListener('change',s=>{if(s==='active')void update()})
  // Snapshot uses the existing read-only Windmill job; avoid frequent worker load.
  const interval=setInterval(()=>void update(),5*60_000)
  return()=>{closed=true;controller?.abort();clearTimeout(timer);clearInterval(interval);app.remove()}
 },[enabled,focused,connected,connection.url,connection.token,key,attempt,showHealth])
 const current=state.key===key&&connected?state:blank
 return {preview,connected,connectionStatus,refresh,snapshot:preview?sample:current.snapshot,health:preview?sampleHealth:current.health,loading:!preview&&connected&&(current.loading||current.attempt!==attempt),error:current.error,healthError:current.healthError}
}
