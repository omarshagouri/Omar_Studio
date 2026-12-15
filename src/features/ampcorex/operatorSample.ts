import type {Snapshot,Health,Video,Format} from './operator'
const time='2026-01-01T09:00:00Z'
const video=(format:Format,id:string,title:string,stage:string,status:string,cost:number|null):Video=>({format,id,title,stage,status,cost,date:'',folder:'',visual:'',file:'',next:'',history:[{stage,status,row:2,cost}]})
const sf='f/ampcorex/Short_Form/example_research',lf='f/ampcorex/Long_form/example_render'
export const sample:Snapshot={schema:1,asOf:time,agents:[
 {path:sf,summary:'Example research agent',language:'bun',hash:'example',version:'V1.0',model:'Example model',provider:'Sample provider',criteria:[],sharedCriteria:false,notUsed:false},
 {path:lf,summary:'Example render agent',language:'bun',hash:'example',version:'V1.0',model:'',provider:'Sample provider',criteria:[],sharedCriteria:false,notUsed:false},
],runs:[
 {id:'example1',path:sf,status:'Success',created:time,started:time,scheduled:null,duration:12000,schedule:''},
 {id:'example2',path:lf,status:'Failed',created:time,started:time,scheduled:null,duration:42000,schedule:''},
],schedules:[{path:'example-schedule',script:sf,enabled:true,cron:'0 0 8 * * *',timezone:'Europe/Oslo'}],pipelines:[
 {format:'SF',id:'',warnings:[],videos:[video('SF','EX-SF-001','How winter changes EV range','Scored','Wait',null),video('SF','EX-SF-002','Example battery guide','Covered','Published',0.12)]},
 {format:'LF',id:'',warnings:[],videos:[video('LF','EX-LF-001','A guide to home charging','Scripted','Scripted',0.5)]},
],errors:[],links:[]}
export const sampleHealth:Health={asOf:time,cpu:24,ram:{used:5,total:10,available:5,percent:50},disk:{used:40,total:100,available:60,percent:40},uptime:86400,scope:'Sample worker metrics',responding:true,services:[{name:'Example service',ok:true}],warnings:[{level:'warning',message:'Example backup not verified'}],backupVerified:false}
