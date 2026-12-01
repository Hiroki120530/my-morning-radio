const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const memory=new Map();
const storage={
 getItem:k=>memory.get(k)||null,
 setItem:(k,v)=>memory.set(k,String(v)),
 removeItem:k=>memory.delete(k)
};
let requestedUrl='',lastAuthorization='',requests=0;
const root={
 localStorage:storage,
 fetch:async(url,opts)=>{
  requestedUrl=url;lastAuthorization=opts.headers.Authorization;requests++;
  return {ok:true,json:async()=>({items:[
   {status:'confirmed',summary:'定例ミーティング',start:{dateTime:'2026-12-01T09:00:00+09:00'},
    end:{dateTime:'2026-12-01T09:30:00+09:00'}},
   {status:'confirmed',summary:'休暇',start:{date:'2026-12-01'},end:{date:'2026-12-02'}},
   {status:'cancelled',summary:'中止',start:{dateTime:'2026-12-01T10:00:00+09:00'},
    end:{dateTime:'2026-12-01T11:00:00+09:00'}},
   {status:'confirmed',summary:'公開予定',transparency:'transparent',
    start:{dateTime:'2026-12-01T13:00:00+09:00'},end:{dateTime:'2026-12-01T13:30:00+09:00'}}
  ]})};
 },
 setInterval(fn){fn();return 1},
 clearInterval(){},
 google:{accounts:{oauth2:{
  initTokenClient(config){
   assert.equal(config.scope,'https://www.googleapis.com/auth/calendar.readonly');
   return {requestAccessToken(){
    config.callback({access_token:'temporary-test-token',expires_in:3600});
   }};
  },
  revoke(token,callback){
   assert.equal(token,'temporary-test-token');
   callback();
  }
 }}},
 speechSynthesis:{getVoices:()=>[],speak(utterance){this.last=utterance},cancel(){}},
 SpeechSynthesisUtterance:class{constructor(text){this.text=text}}
};
const context={window:root,URLSearchParams,Date,Intl,Error,String,Number,Promise};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../site/calendar.js'),'utf8'),context);
const c=root.RadioCalendar;
assert.equal(c.jstToday(new Date('2026-11-30T15:05:00Z')),'2026-12-01');
assert.equal(c.formatTime('2026-12-01T09:00:00+09:00'),'9時00分');
assert.equal(c.buildNarration([]),'続いて今日の予定です。Googleカレンダーで確認できた予定は、今日はありません。');
assert.match(c.buildNarration([{summary:'昼の予定',start:{date:'2026-12-01'}}]),/終日の予定は、昼の予定です。/);
assert.equal(c.isReady(),false);
assert.throws(()=>c.setClientId('not-a-client-secret'),/OAuth/);
const validId='123456-test.apps.googleusercontent.com';
c.setClientId(validId);
assert.equal(c.clientId(),validId);
assert.equal(root.localStorage.getItem('morning-radio-oauth-client-id-v1'),validId);
let state=null;
c.init(next=>{state=next});
(async()=>{
 await c.connect();
 assert.equal(requests,1);
 assert.equal(lastAuthorization,'Bearer temporary-test-token');
 assert.match(requestedUrl,/www.googleapis.com\/calendar\/v3\/calendars\/primary\/events/);
 assert.match(requestedUrl,/timeZone=Asia%2FTokyo/);
 assert.equal(c.getEvents().length,2);
 assert.match(c.getNarration(),/定例ミーティング/);
 assert.match(c.getNarration(),/9時00分から9時30分まで/);
 assert.match(c.getNarration(),/終日の予定は、休暇です。/);
 assert.equal(state.ready,true);
 let ended=false;
 assert.equal(c.speak(()=>{ended=true},()=>{}),true);
 assert.match(root.speechSynthesis.last.text,/定例ミーティング/);
 root.speechSynthesis.last.onend();
 assert.equal(ended,true);
 c.disconnect();
 assert.equal(c.isReady(),false);
 assert.equal(c.getEvents().length,0);
 assert.equal(c.getNarration(),'');
 assert.equal(root.localStorage.getItem('morning-radio-oauth-client-id-v1'),validId);
 assert.equal(JSON.stringify([...memory.entries()]).includes('temporary-test-token'),false);
 process.stdout.write('Private browser calendar integration OK\n');
})().catch(e=>{console.error(e);process.exitCode=1});
