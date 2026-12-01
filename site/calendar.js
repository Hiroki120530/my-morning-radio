/* MY MORNING RADIO: private, browser-only Google Calendar integration.
 * No event title, OAuth token, or meeting location is ever uploaded to GitHub
 * Pages or sent to the radio build server. Google API is called by the user's
 * own browser after explicit read-only authorization.
 */
(function(root){
  'use strict';
  const JST='Asia/Tokyo';
  const SCOPE='https://www.googleapis.com/auth/calendar.readonly';
  const API='https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const CONFIG_KEY='morning-radio-oauth-client-id-v1';
  let token='', expiresAt=0, tokenClient=null, pendingConnect=null, events=[], loadedDay='';
  let onUpdate=()=>{}, activeUtterance=null, speechActive=false;
  const safeText=s=>String(s||'').replace(/\s+/g,' ').trim().slice(0,120);

  function jstToday(now=new Date()){
    return new Intl.DateTimeFormat('en-CA',{timeZone:JST,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  }
  function timeAt(dateString, hour=0){
    return dateString+'T'+String(hour).padStart(2,'0')+':00:00+09:00';
  }
  function nextDay(dateString){
    const d=new Date(dateString+'T12:00:00Z');
    d.setUTCDate(d.getUTCDate()+1);
    return d.toISOString().slice(0,10);
  }
  function formatTime(iso){
    if(!iso)return '';
    const parts=new Intl.DateTimeFormat('ja-JP',{timeZone:JST,hour:'numeric',minute:'2-digit',hour12:false}).formatToParts(new Date(iso));
    return (parts.find(p=>p.type==='hour')?.value||'')+'時'+(parts.find(p=>p.type==='minute')?.value||'')+'分';
  }
  function narrateEvent(event){
    const subject=safeText(event.summary||'予定');
    if(event.start?.date && !event.start?.dateTime) return '終日の予定は、'+subject+'です。';
    const start=formatTime(event.start?.dateTime);
    const end=event.end?.dateTime?formatTime(event.end.dateTime):'';
    if(start&&end)return start+'から'+end+'まで、'+subject+'です。';
    if(start)return start+'から、'+subject+'です。';
    return subject+'です。';
  }
  function buildNarration(items){
    if(!items || !items.length) return '続いて今日の予定です。Googleカレンダーで確認できた予定は、今日はありません。';
    return '続いて今日の予定です。'+items.slice(0,15).map(narrateEvent).join(' ') +
      (items.length>15?'ほかにも予定があります。':'')+'以上が今日の予定です。';
  }
  function hasAccess(){return !!token && Date.now()<expiresAt-30000;}
  function isReady(){return hasAccess() && loadedDay===jstToday();}
  function getEvents(){return events.slice();}
  function getNarration(){return isReady()?buildNarration(events):'';}
  function notify(){onUpdate({connected:hasAccess(),ready:isReady(),events:getEvents(),narration:getNarration()});}
  function clientId(){
    try{return root.localStorage.getItem(CONFIG_KEY)||''}catch(e){return ''}
  }
  function setClientId(id){
    const candidate=String(id||'').trim();
    if(candidate && !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(candidate))
      throw Error('Google Cloudのウェブアプリ用OAuthクライアントIDを入力してください。');
    try{if(candidate)root.localStorage.setItem(CONFIG_KEY,candidate);
         else root.localStorage.removeItem(CONFIG_KEY)}catch(e){}
    tokenClient=null;token='';expiresAt=0;events=[];loadedDay='';notify();
  }
  function ensureGoogleSdk(){
    return new Promise((resolve,reject)=>{
      if(root.google?.accounts?.oauth2?.initTokenClient){resolve();return}
      let count=0;
      const id=root.setInterval(()=>{
        if(root.google?.accounts?.oauth2?.initTokenClient){
          root.clearInterval(id);resolve();
        }else if(++count>=50){
          root.clearInterval(id);reject(Error('Google認証ライブラリを読み込めませんでした。通信を確認してください。'))
        }
      },100);
    });
  }
  async function connect(){
    const id=clientId();
    if(!id)throw Error('先にGoogle OAuthのクライアントIDを設定してください。');
    await ensureGoogleSdk();
    if(!tokenClient){
      tokenClient=root.google.accounts.oauth2.initTokenClient({
        client_id:id,scope:SCOPE,
        callback: response=>{
          if(response.error || !response.access_token){
            if(pendingConnect){pendingConnect.reject(Error('Googleカレンダーへの接続が許可されませんでした。'));pendingConnect=null}
            return;
          }
          token=response.access_token;
          expiresAt=Date.now()+Number(response.expires_in||3000)*1000;
          if(pendingConnect){pendingConnect.resolve();pendingConnect=null}
        },
        error_callback:()=>{
          if(pendingConnect){pendingConnect.reject(Error('認証ウィンドウが閉じられました。'));pendingConnect=null}
        }
      });
    }
    if(!hasAccess()){
      // This user-initiated popup is needed because GitHub Pages has no
      // Google credentials and must not proxy private events publicly.
      await new Promise((resolve,reject)=>{
        pendingConnect={resolve,reject};
        tokenClient.requestAccessToken({prompt:'consent'});
      });
    }
    await refresh();
    return getEvents();
  }
  async function refresh(){
    if(!hasAccess())throw Error('カレンダーの接続期限が切れています。再接続してください。');
    const day=jstToday();
    const query=new URLSearchParams({
      timeMin:timeAt(day),timeMax:timeAt(nextDay(day)),
      singleEvents:'true',orderBy:'startTime',maxResults:'100',
      timeZone:JST,showDeleted:'false',
      fields:'nextPageToken,items(status,summary,start,end,transparency,eventType)'
    });
    const headers={Authorization:'Bearer '+token};
    let url=API+'?'+query.toString(),all=[],page=0;
    do{
      const response=await root.fetch(url,{headers,cache:'no-store'});
      if(!response.ok){
        if(response.status===401){token='';expiresAt=0}
        notify();
        throw Error('Googleカレンダーの取得に失敗しました。HTTP '+response.status);
      }
      const result=await response.json();
      for(const event of result.items||[]){
        if(event.status==='cancelled'||event.transparency==='transparent')continue;
        // Focus time blocks and all-day entries; no descriptions, attendees,
        // calendar IDs or location are ever requested or retained.
        all.push({
          summary:safeText(event.summary||'予定'),
          start:event.start?.dateTime?{dateTime:event.start.dateTime}:{date:event.start?.date},
          end:event.end?.dateTime?{dateTime:event.end.dateTime}:{date:event.end?.date}
        });
      }
      url=result.nextPageToken?API+'?'+query.toString()+'&pageToken='+encodeURIComponent(result.nextPageToken):'';
      page++;
    }while(url && page<5);
    events=all;loadedDay=day;notify();
    return events;
  }
  function stopSpeech(){
    if(root.speechSynthesis && speechActive)root.speechSynthesis.cancel();
    speechActive=false;activeUtterance=null;
  }
  function speak(onFinished,onError){
    if(!isReady()){
      onError?.(Error('予定が読み込まれていません。'));
      return false;
    }
    if(!root.speechSynthesis||!root.SpeechSynthesisUtterance){
      onError?.(Error('この端末は予定の読み上げに対応していません。'));
      return false;
    }
    stopSpeech();
    const u=new root.SpeechSynthesisUtterance(buildNarration(events));
    u.lang='ja-JP';u.rate=1.0;u.pitch=1;
    const available=root.speechSynthesis.getVoices?.()||[];
    u.voice=available.find(v=>v.lang==='ja-JP')||available.find(v=>v.lang.startsWith('ja'))||null;
    speechActive=true;activeUtterance=u;
    u.onend=()=>{if(activeUtterance!==u)return;speechActive=false;activeUtterance=null;onFinished?.()};
    u.onerror=e=>{if(activeUtterance!==u)return;speechActive=false;activeUtterance=null;onError?.(Error('予定の読み上げを開始できませんでした。'))};
    root.speechSynthesis.speak(u);
    return true;
  }
  function disconnect(){
    stopSpeech();
    if(token && root.google?.accounts?.oauth2?.revoke)
      root.google.accounts.oauth2.revoke(token,()=>{});
    token='';expiresAt=0;events=[];loadedDay='';notify();
  }
  function init(callback){onUpdate=typeof callback==='function'?callback:()=>{};notify()}
  root.RadioCalendar={init,connect,disconnect,refresh,setClientId,clientId,
    getEvents,isReady,getNarration,buildNarration,jstToday,formatTime,speak,stopSpeech};
})(window);
