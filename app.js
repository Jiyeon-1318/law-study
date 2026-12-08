(() => {
  'use strict';
  const DATA = window.STUDY_DATA;
  const ADVANCED_EXAMS = window.ADVANCED_EXAMS || [];
  const PDF_SETS = {
    practice: [
      ['연습문제 1·2','총론 · 계약총론','[연습문제] 채권각론 - 1. 총론, 2. 계약총론.pdf',[1,2,3,4],10],
      ['연습문제 3','계약각론 총설 · 증여 · 매매','[연습문제] 채권각론 - 3. 계약각론 총설, 증여, 매매.pdf',[5,6,7],10],
      ['연습문제 4','교환 · 소비대차 · 사용대차 · 임대차','[연습문제] 채권각론 - 4. 교환, 소비대차, 사용대차, 임대차.pdf',[8,9,10],10],
      ['연습문제 5','도급 · 여행 · 위임 · 현상광고 · 조합 · 사무관리','[연습문제] 채권각론 - 5. 도급, 여행, 위임, 현상광고, 조합, 사무관리.pdf',[11,12]],
      ['연습문제 6','부당이득 · 불법행위','[연습문제] 채권각론 - 6. 부당이득, 불법행위.pdf',[13,14,15]]
    ]
  };
  const KEY = 'law-study-v1';
  const DRAFT_KEY = 'law-study-drafts-v1';
  const CLOUD_TABLE = 'study_progress';
  const CIRC = ['①','②','③','④','⑤','⑥'];
  const titles = {dashboard:'학습 홈',practice:'단원별 학습',mock:'모의고사 20회',advanced:'심화 모의고사 10회',review:'오답·즐겨찾기',ai:'AI 출제 센터'};
  let state = load();
  let drafts = loadDrafts();
  let session = null;
  let timerId = null;
  let timerDeadline = null;
  let currentPage = 'dashboard';
  let cloudUser = null;
  let cloudReady = false;
  let cloudSaveTimer = null;
  let connectingUserId = null;
  const view = document.getElementById('view');
  const cloudStatus = document.getElementById('cloudStatus');
  const cloudAuth = document.getElementById('cloudAuth');
  const cloudConfig = window.SUPABASE_CONFIG;
  const cloud = window.supabase && cloudConfig
    ? window.supabase.createClient(cloudConfig.url,cloudConfig.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    : null;

  function cleanState(value={}){
    return {
      answers:value.answers&&typeof value.answers==='object'&&!Array.isArray(value.answers)?value.answers:{},
      bookmarks:Array.isArray(value.bookmarks)?value.bookmarks:[],
      history:Array.isArray(value.history)?value.history:[],
      customExams:Array.isArray(value.customExams)?value.customExams:[]
    };
  }
  function load(){try{return cleanState(JSON.parse(localStorage.getItem(KEY)||'{}'))}catch{return cleanState()}}
  function save(sync=true){localStorage.setItem(KEY,JSON.stringify(state));updateSide();if(sync)queueCloudSave()}
  function mergeState(local,remote){
    const a=cleanState(remote),b=cleanState(local),answers={...a.answers};
    Object.entries(b.answers).forEach(([id,item])=>{if(!answers[id]||Number(item.date||0)>=Number(answers[id].date||0))answers[id]=item});
    const attemptKey = item => JSON.stringify([item.examId || item.round, item.title, item.date, item.score, item.total]);
    const history = [...new Map([...a.history, ...b.history].map(item => [attemptKey(item), item])).values()]
      .sort((x,y)=>Number(y.date||0)-Number(x.date||0)).slice(0,100);
    const customExams=[...a.customExams,...b.customExams].filter((item,index,list)=>index===list.findIndex(x=>`${x.title}|${x.date}`===`${item.title}|${item.date}`));
    return {answers,bookmarks:[...new Set([...a.bookmarks,...b.bookmarks])],history,customExams};
  }
  function setCloudStatus(text,type=''){cloudStatus.textContent=text;cloudStatus.className=`cloud-status ${type}`.trim()}
  function queueCloudSave(){
    if(!cloud||!cloudReady||!cloudUser)return;
    clearTimeout(cloudSaveTimer);setCloudStatus('저장 중…','syncing');
    cloudSaveTimer=setTimeout(pushCloud,700);
  }
  async function pushCloud(){
    if(!cloud||!cloudReady||!cloudUser)return;
    const payload=JSON.parse(JSON.stringify(state));
    const {error}=await cloud.from(CLOUD_TABLE).upsert({user_id:cloudUser.id,data:payload,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(error){console.error(error);setCloudStatus('동기화 오류','error');return}
    setCloudStatus('클라우드 저장됨','online');
  }
  async function connectCloudUser(user){
    if(!user||connectingUserId===user.id||cloudUser?.id===user.id&&cloudReady)return;
    connectingUserId=user.id;cloudUser=user;cloudReady=false;cloudAuth.textContent='내 계정';setCloudStatus('기록 불러오는 중…','syncing');
    const {data,error}=await cloud.from(CLOUD_TABLE).select('data').eq('user_id',user.id).maybeSingle();
    if(error){
      console.error(error);connectingUserId=null;
      setCloudStatus(error.code==='42P01'?'테이블 설정 필요':'연결 오류','error');
      return;
    }
    state=data?.data?mergeState(state,data.data):cleanState(state);
    save(false);cloudReady=true;connectingUserId=null;
    await pushCloud();
    if(!session)go(currentPage);else updateSide();
  }
  async function initCloud(){
    if(!cloud){setCloudStatus('로컬 저장만 사용','error');cloudAuth.disabled=true;return}
    const {data,error}=await cloud.auth.getSession();
    if(error){console.error(error);setCloudStatus('로그인 확인 오류','error')}
    if(data?.session?.user)await connectCloudUser(data.session.user);
    cloud.auth.onAuthStateChange((event,authSession)=>{
      setTimeout(()=>{
        if(authSession?.user)connectCloudUser(authSession.user);
        else if(event==='SIGNED_OUT'){cloudUser=null;cloudReady=false;cloudAuth.textContent='클라우드 로그인';setCloudStatus('이 기기에 저장됨')}
      },0);
    });
  }
  function cloudLogin(){
    if(!cloud)return;
    openModal(`<span class="badge green">SUPABASE SYNC</span><h3>학습기록 클라우드 로그인</h3><p class="modal-help">같은 이메일로 로그인하면 PC, iPad, iPhone에서 풀이 기록이 자동으로 합쳐집니다.</p><form id="cloudLoginForm"><label class="field-label" for="cloudEmail">이메일</label><input class="search cloud-email" id="cloudEmail" type="email" autocomplete="email" placeholder="name@example.com" required><button class="btn gold cloud-login-submit" type="submit">로그인 링크 받기</button><p class="form-message" id="cloudLoginMessage"></p></form>`);
    document.getElementById('cloudLoginForm').onsubmit=async e=>{
      e.preventDefault();const button=e.submitter,email=document.getElementById('cloudEmail').value.trim(),message=document.getElementById('cloudLoginMessage');
      button.disabled=true;message.textContent='메일을 보내는 중입니다…';
      const redirectTo=location.protocol==='http:'||location.protocol==='https:'?`${location.origin}${location.pathname}`:undefined;
      const options=redirectTo?{emailRedirectTo:redirectTo}:undefined;
      const {error}=await cloud.auth.signInWithOtp({email,options});
      button.disabled=false;message.textContent=error?`전송 실패: ${error.message}`:'메일함에서 로그인 링크를 눌러주세요.';message.className=`form-message ${error?'error':'success'}`;
    };
  }
  function cloudAccount(){
    openModal(`<span class="badge green">SYNC ON</span><h3>클라우드 동기화 중</h3><p class="modal-help"><b>${esc(cloudUser.email||'로그인 사용자')}</b><br>이 계정으로 풀이·오답·즐겨찾기·시험 기록을 저장하고 있습니다.</p><button class="btn light" id="cloudSyncNow">지금 동기화</button> <button class="btn danger" id="cloudLogout">로그아웃</button>`);
    document.getElementById('cloudSyncNow').onclick=async()=>{await pushCloud();toast('클라우드에 저장했습니다.');closeModal()};
    document.getElementById('cloudLogout').onclick=async()=>{await cloud.auth.signOut();closeModal();toast('클라우드에서 로그아웃했습니다.')};
  }
  function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function strip(s=''){const d=document.createElement('div');d.innerHTML=s;return d.textContent||''}
  function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(36)}
  function uid(q){return q.id||`q_${hash(strip(q.q)+'|'+q.o.join('|'))}`}
  function answerKeys(q){return Array.isArray(q.a)?q.a:[q.a]}
  function isAnswerCorrect(q,answer){return answer!==null&&answerKeys(q).includes(answer)}
  function answerLabel(q){return answerKeys(q).map(i=>CIRC[i]||String(i+1)).join('·')}
  function pdfPracticeQuestions(setIndex){
    const set=PDF_SETS.practice[setIndex],lectures=set[3],limit=set[4];let serial=0;
    return lectures.flatMap(n=>{const L=DATA.practice.find(x=>x.n===n);return (limit?L.q.slice(0,limit):L.q).map(q=>({...q,id:`r${setIndex+1}_${serial++}`,c:`${L.n}강 · ${L.t}`,s:'연습문제 PDF'}))});
  }
  function workbookQuestions(setIndex,category=null){
    const set=DATA.workbook[setIndex];
    return set.q.map((q,i)=>({...q,id:`w${set.n}_${i}`,c:q.c||'기타',s:`워크북 · ${set.t}`})).filter(q=>!category||q.c===category);
  }
  function normalize(){
    const practice=DATA.practice.flatMap(L=>L.q.map((q,i)=>({...q,id:`p${L.n}_${i}`,c:`${L.n}강 · ${L.t}`,s:'웹교안 문제'})));
    const pdfPractice=PDF_SETS.practice.flatMap((_,i)=>pdfPracticeQuestions(i));
    const workbook=DATA.workbook.flatMap((_,i)=>workbookQuestions(i));
    const mock=DATA.mock.flatMap((E,ei)=>E.q.map((q,i)=>({...q,id:`m${ei+1}_${i}`})));
    const advanced = ADVANCED_EXAMS.flatMap(exam => exam.groups.flatMap(group => group.questions));
    return {practice,pdfPractice,workbook,mock,all:[...pdfPractice,...practice,...workbook,...mock,...advanced]};
  }
  const bank=normalize();
  const questionsById = new Map(bank.all.map(question => [uid(question), question]));

  function loadDrafts() {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch {
      return {};
    }
  }

  function persistDrafts(key, draft) {
    try {
      drafts = key === undefined ? {} : loadDrafts();
      if (key !== undefined) delete drafts[key];
      if (draft) drafts[key] = draft;
      localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
      return true;
    } catch {
      if (draft) drafts[key] = draft;
      return false;
    }
  }

  function saveDraft() {
    if (!session || session.completed) return true;
    rememberRemainingTime();
    const {key, title, mode, round, examId, index, selected, revealed, left, minutes, page} = session;
    const draft = {
      key, title, mode, round, examId, index, selected: [...selected], revealed: [...revealed],
      left, minutes, page, updated: Date.now(), ids: session.questions.map(uid)
    };
    return persistDrafts(key, draft);
  }

  function removeDraft(key) {
    persistDrafts(key);
  }

  function resolveDraft(draft) {
    if (!Array.isArray(draft?.ids) || !draft.ids.length) return null;
    const custom = new Map(state.customExams.flatMap(exam => exam.questions).map(q => [uid(q), q]));
    const questions = draft.ids.map(id => questionsById.get(id) || custom.get(id));
    return questions.every(Boolean) ? questions : null;
  }

  function latestDraft() {
    return Object.values(drafts).reverse().sort((a,b)=>(b?.updated || 0) - (a?.updated || 0))
      .find(draft => Number.isInteger(draft?.index) && Boolean(resolveDraft(draft)));
  }
  function rng(seed){let x=seed|0;return()=>((x=Math.imul(48271,x)%2147483647)&2147483647)/2147483647}
  function seeded(items,seed){const a=[...items],r=rng(seed);for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
  function examQuestions(round){
    if(round>20){const custom=state.customExams[round-21];return custom?custom.questions:[]}
    const sources=seeded(bank.mock,round*7919).slice(0,20);
    const practice=seeded(bank.practice,round*104729).slice(0,10);
    return seeded([...sources,...practice],round*1543);
  }
  function pct(a,b){return b?Math.round(a/b*100):0}
  function stats(){
    const entries=Object.values(state.answers),done=entries.length,correct=entries.filter(x=>x.correct).length;
    const wrongIds=new Set(entries.filter(x=>!x.correct).map(x=>x.id));
    return {done,correct,rate:pct(correct,done),wrong:wrongIds.size,exams:state.history.length};
  }
  function updateSide(){const s=stats(),p=Math.min(100,pct(s.done,bank.all.length));document.getElementById('sideProgress').style.width=p+'%';document.getElementById('sideProgressText').textContent=`${s.done}문항 학습 · ${s.rate}%`}
  function toast(msg){const el=document.getElementById('toast');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),1800)}
  function go(page){
    if (!saveDraft()) toast('이 브라우저에 진행 상황을 저장하지 못했습니다.');
    stopTimer();session=null;currentPage=page;
    document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
    document.getElementById('pageTitle').textContent=titles[page];
    document.querySelector('.sidebar').classList.remove('open');
    ({dashboard,practice,mock,advanced,review,ai}[page]||dashboard)();window.scrollTo(0,0);
  }
  document.getElementById('nav').onclick=e=>{const b=e.target.closest('button[data-page]');if(b)go(b.dataset.page)};
  document.getElementById('menuBtn').onclick=()=>document.querySelector('.sidebar').classList.toggle('open');
  cloudAuth.onclick=()=>cloudUser?cloudAccount():cloudLogin();
  document.getElementById('resetData').onclick=()=>{
    if (!confirm('모든 풀이·오답·시험 기록과 진행 중인 학습을 초기화할까요?')) return;
    stopTimer();
    session = null;
    drafts = {};
    persistDrafts();
    state = cleanState();
    save();
    go('dashboard');
  };

  function dashboard(){
    const s=stats(),recent=state.history[0];
    const draft = latestDraft();
    const resume = draft
      ? `<p>${esc(draft.title)} · ${draft.index + 1} / ${draft.ids.length}번</p><button class="btn gold" data-act="resume">이어서 풀기</button>`
      : '<button class="btn gold" data-act="continue">학습 시작하기</button>';
    view.innerHTML=`<section class="hero"><div><span class="eyebrow">Civil Law · Special Contracts</span><h1>오늘도 한 문제씩, 판례처럼 정확하게.</h1><p>자료별로 학습하고 일반·심화 모의고사로 시험 감각을 점검하세요.</p></div><div class="cta">${resume}</div></section>
    <section class="stats"><div class="stat"><small>학습한 문제</small><strong>${s.done}</strong><i>전체 ${bank.all.length}문항</i></div><div class="stat"><small>누적 정답률</small><strong>${s.rate}%</strong><i>${s.correct}문항 정답</i></div><div class="stat"><small>복습할 오답</small><strong>${s.wrong}</strong><i>반복 풀이 권장</i></div><div class="stat"><small>완료한 시험</small><strong>${s.exams}</strong><i>${recent?`최근 ${recent.score}/${recent.total}`:'첫 시험을 시작하세요'}</i></div></section>
    <div class="section-head"><div><h2>추천 학습</h2><p>현재 기록을 기준으로 바로 이어서 학습합니다.</p></div></div>
    <section class="grid"><button class="course-card" data-act="practice"><div class="topline"><span class="badge">3 SOURCES</span><span>→</span></div><h3>단원별 학습</h3><p>연습문제 · 웹교안 문제 · 워크북을 구분해 학습합니다.</p></button><button class="course-card" data-act="wrong"><div class="topline"><span class="badge red">REVIEW</span><span>→</span></div><h3>오답 집중 복습</h3><p>틀린 문제 ${s.wrong}개를 다시 풀어 기억을 강화합니다.</p></button><button class="course-card" data-act="exam"><div class="topline"><span class="badge green">30 QUESTIONS</span><span>→</span></div><h3>실전 모의고사</h3><p>해설은 제출 후 공개되며 시험 기록이 저장됩니다.</p></button></section>`;
    view.onclick=e=>{const a=e.target.closest('[data-act]')?.dataset.act;if(a==='continue'||a==='practice')go('practice');if(a==='wrong')go('review');if(a==='exam')go('mock');if(a==='resume'&&draft)resumeDraft(draft)};
  }
  function studyTabs(active){return `<div class="study-tabs"><button data-study-tab="practice" class="${active==='practice'?'active':''}">연습문제</button><button data-study-tab="web" class="${active==='web'?'active':''}">웹교안 문제</button><button data-study-tab="workbook" class="${active==='workbook'?'active':''}">워크북 문제</button></div>`}
  function studyHome(){
    const webDone=bank.practice.filter(q=>state.answers[q.id]).length;
    const practiceDone=bank.pdfPractice.filter(q=>state.answers[q.id]).length;
    const workbookDone=bank.workbook.filter(q=>state.answers[q.id]).length;
    const sources=[
      ['practice','PRACTICE','연습문제','PDF 문제지 기준 167문항',practiceDone,bank.pdfPractice.length],
      ['web','WEB LECTURE','웹교안 문제','1~15강 · 즉시 채점 282문항',webDone,bank.practice.length],
      ['workbook','ADVANCED','워크북 문제','5개 묶음 · 분야별 심화 300문항',workbookDone,bank.workbook.length]
    ];
    const cards=sources.map(x=>`<button class="source-card" data-study-source="${x[0]}"><div class="topline"><span class="badge ${x[0]==='workbook'?'red':x[0]==='web'?'green':''}">${x[1]}</span><span>→</span></div><h3>${x[2]}</h3><p>${x[3]}</p><div class="mini-progress"><i style="width:${pct(x[4],x[5])}%"></i></div><div class="card-meta"><span>${x[4]} / ${x[5]} 학습</span><span>${pct(x[4],x[5])}%</span></div></button>`).join('');
    view.innerHTML=`<div class="section-head"><div><h2>단원별 학습</h2><p>학습할 문제 자료를 선택하세요.</p></div></div><div class="material-note"><strong>3개 문제군</strong><span>연습문제 · 웹교안 문제 · 워크북 심화문제를 각각 독립적으로 학습합니다.</span></div><section class="source-grid">${cards}</section>`;
    view.onclick=studyClick;
  }
  function pdfStudy(){
    const cards=PDF_SETS.practice.map((item,i)=>`<button class="course-card pdf-card" data-practice-set="${i}"><div class="topline"><span class="badge">${esc(item[0])}</span><span>${pdfPracticeQuestions(i).length}문항 →</span></div><h3>${esc(item[1])}</h3><p>문제 풀기 · 즉시 채점 · 정답 및 해설</p></button>`).join('');
    view.innerHTML=`<div class="section-head"><div><h2>단원별 학습</h2><p>연습문제, 웹교안 문제, 워크북 문제를 자료별로 학습합니다.</p></div></div>${studyTabs('practice')}<div class="material-note"><strong>연습문제</strong><span>PDF 5권의 167문항을 문제지 순서대로 풀고 즉시 정답·해설을 확인합니다.</span></div><section class="grid">${cards}</section>`;
    view.onclick=studyClick;
  }
  function workbookStudy(){
    const groups=DATA.workbook.map((set,si)=>{
      const categories=[...new Set(set.q.map(q=>q.c||'기타'))];
      const ids=set.q.map((_,i)=>`w${set.n}_${i}`),done=ids.filter(id=>state.answers[id]).length,rate=pct(done,set.q.length);
      const buttons=[`<button class="category-pill primary" data-workbook-set="${si}" data-workbook-category="-1">전체 ${set.q.length}문항</button>`,...categories.map((cat,ci)=>`<button class="category-pill" data-workbook-set="${si}" data-workbook-category="${ci}">${esc(cat)} ${set.q.filter(q=>(q.c||'기타')===cat).length}</button>`)].join('');
      return `<article class="workbook-set"><div class="workbook-head"><div><span class="badge">WORKBOOK ${set.n}</span><h3>${esc(set.t)}</h3><p>${set.q.length}문항 · ${categories.length}개 분야</p></div><strong>${rate}%</strong></div><div class="mini-progress"><i style="width:${rate}%"></i></div><div class="category-pills">${buttons}</div></article>`;
    }).join('');
    view.innerHTML=`<div class="section-head"><div><h2>단원별 학습</h2><p>연습문제, 웹교안 문제, 워크북 문제를 자료별로 학습합니다.</p></div></div>${studyTabs('workbook')}<div class="material-note"><strong>워크북 심화문제</strong><span>원본 HTML의 5개 묶음과 분야 구분을 그대로 유지했습니다. 전체 또는 분야별로 선택해 학습하세요.</span></div><section class="workbook-groups">${groups}</section>`;
    view.onclick=studyClick;
  }
  function practice(tab='home',filter=''){
    if(tab==='home'){studyHome();return}
    if(tab==='practice'){pdfStudy();return}
    if(tab==='workbook'){workbookStudy();return}
    const cards=DATA.practice.filter(L=>!filter||(`${L.n}강 ${L.t}`).includes(filter)).map(L=>{
      const ids=L.q.map((_,i)=>`p${L.n}_${i}`),done=ids.filter(id=>state.answers[id]).length,rate=pct(done,L.q.length);
      return `<button class="course-card" data-lec="${L.n}"><div class="topline"><span class="badge">${L.n}강</span><span>${L.q.length}문항</span></div><h3>${esc(L.t)}</h3><p>웹교안 문제 · 즉시 채점 및 해설</p><div class="mini-progress"><i style="width:${rate}%"></i></div><div class="card-meta"><span>${done}/${L.q.length} 학습</span><span>${rate}%</span></div></button>`}).join('');
    view.innerHTML=`<div class="section-head"><div><h2>단원별 학습</h2><p>연습문제, 웹교안 문제, 워크북 문제를 자료별로 학습합니다.</p></div></div>${studyTabs('web')}<div class="toolbar"><input class="search" id="lecSearch" placeholder="단원명 검색" value="${esc(filter)}"><select class="select" id="order"><option value="asc">1강부터</option><option value="weak">취약 단원 우선</option></select></div><section class="grid" id="courseGrid">${cards}</section>`;
    document.getElementById('lecSearch').onchange=e=>practice('web',e.target.value.trim());
    view.onclick=studyClick;
  }
  function studyClick(e){
    const source=e.target.closest('[data-study-source]');if(source){practice(source.dataset.studySource);return}
    const tab=e.target.closest('[data-study-tab]');if(tab){practice(tab.dataset.studyTab);return}
    const start=e.target.closest('[data-practice-set]');if(start){const i=+start.dataset.practiceSet,item=PDF_SETS.practice[i];startQuiz(pdfPracticeQuestions(i),{title:`${item[0]} · ${item[1]}`,mode:'learn'});return}
    const wb=e.target.closest('[data-workbook-set]');if(wb){const si=+wb.dataset.workbookSet,ci=+wb.dataset.workbookCategory,set=DATA.workbook[si],categories=[...new Set(set.q.map(q=>q.c||'기타'))],category=ci<0?null:categories[ci],questions=workbookQuestions(si,category);startQuiz(questions,{title:`워크북 ${set.n} · ${set.t}${category?` · ${category}`:' · 전체'}`,mode:'learn'});return}
    const b=e.target.closest('[data-lec]');if(b){const L=DATA.practice.find(x=>x.n===+b.dataset.lec);startQuiz(L.q.map((q,i)=>({...q,id:`p${L.n}_${i}`,c:`${L.n}강 · ${L.t}`,s:'웹교안 문제'})),{title:`${L.n}강 · ${L.t} · 웹교안 문제`,mode:'learn'})}
  }
  function mock(){
    const cards=Array.from({length:20},(_,i)=>i+1).map(n=>{const h=state.history.find(x=>x.round===n),seed=n<=5?'기존 출제문제 중심':'전 범위 균형 구성';return `<button class="exam-card" data-round="${n}"><div class="topline"><span class="badge ${h?'green':''}">${h?'완료':'MOCK'}</span><span>${h?`${h.score}/${h.total}`:'30문항'}</span></div><h3>모의고사 ${String(n).padStart(2,'0')}회</h3><p>${seed} · 제한시간 40분</p><div class="mini-progress"><i style="width:${h?pct(h.score,h.total):0}%"></i></div><div class="card-meta"><span>${h?new Date(h.date).toLocaleDateString('ko-KR'):'미응시'}</span><span>전 범위</span></div></button>`}).join('');
    const custom=state.customExams.map((x,i)=>`<button class="exam-card" data-round="${i+21}"><div class="topline"><span class="badge">AI IMPORT</span><span>${x.questions.length}문항</span></div><h3>${esc(x.title)}</h3><p>ChatGPT에서 가져온 사용자 시험</p></button>`).join('');
    view.innerHTML=`<div class="section-head"><div><h2>실전 모의고사</h2><p>매회 30문항 · 40분 · 제출 후 정답과 해설 공개</p></div><button data-ai>AI 시험 추가</button></div><div class="material-note"><strong>일반 모의고사</strong><span>연습문제·웹교안 수준 · 워크북이 포함된 시험은 <button class="btn light" data-open-advanced>심화 모의고사 10회</button>에서 볼 수 있습니다.</span></div><section class="grid">${cards}${custom}</section>`;
    view.onclick=e=>{if(e.target.closest('[data-open-advanced]'))return go('advanced');if(e.target.closest('[data-ai]'))return go('ai');const b=e.target.closest('[data-round]');if(b){const n=+b.dataset.round;startQuiz(examQuestions(n),{title:n<=20?`모의고사 ${n}회`:state.customExams[n-21].title,mode:'exam',round:n,minutes:40})}};
  }

  function advanced() {
    const cards = ADVANCED_EXAMS.map(exam => {
      const result = state.history.find(item => item.examId === exam.id);
      const draft = drafts[exam.id];
      const total = exam.groups.reduce((sum, group) => sum + group.questions.length, 0);
      const status = draft ? '이어서 풀기' : (result ? '다시 풀기' : '시험 시작');
      const detail = draft ? `${draft.index + 1}번 문항부터` : (result ? `최근 성적 ${result.score}/${result.total}` : '미응시');
      return `<button class="exam-card" data-advanced-round="${exam.id}"><h3>${esc(exam.title)}</h3>
        <p>${total}문항 · 40분</p><div class="card-meta"><span>${detail}</span><span>${status}</span></div></button>`;
    }).join('');
    const topics = ADVANCED_EXAMS[0]?.groups.map(group =>
      `<li>${esc(group.title)} <b>${group.questions.length}문항</b></li>`).join('') || '';
    view.innerHTML = `<div class="section-head"><div><h2>심화 모의고사 10회</h2>
      <p>매회 30문항 · 40분 · 제출 후 정답과 해설 확인</p></div></div>
      <div class="material-note"><div><strong>회차별 출제 범위</strong>
      <ul class="exam-topics">${topics}</ul><span>워크북 20문항 · 웹교안 선별 5문항 · 신규 사례형 5문항</span></div></div>
      <section class="grid">${cards || '<div class="empty">시험 파일을 불러오지 못했습니다. 페이지를 새로고침해 주세요.</div>'}</section>`;
    view.onclick = event => {
      const id = event.target.closest('[data-advanced-round]')?.dataset.advancedRound;
      const exam = ADVANCED_EXAMS.find(item => item.id === id);
      if (!exam) return;
      startQuiz(exam.groups.flatMap(group => group.questions), {
        title: exam.title, examId: exam.id, mode: 'exam', minutes: 40
      });
    };
  }

  function startQuiz(questions, opts) {
    if (!questions?.length) return;
    const key = opts.key || opts.examId || (opts.mode === 'exam'
      ? `exam-${opts.round <= 20 ? opts.round : uid(questions[0])}`
      : `learn-${opts.title}-${currentPage === 'review' ? 'review' : uid(questions[0])}`);
    const draft = drafts[key];
    if (draft && resumeDraft(draft)) return;
    stopTimer();
    session = {
      ...opts, key, page: currentPage, questions,
      index: 0, selected: questions.map(() => null), revealed: questions.map(() => false),
      left: (opts.minutes || 0) * 60, completed: false
    };
    saveDraft();
    renderQuestion();
    if (opts.mode === 'exam') startTimer();
  }

  function resumeDraft(draft) {
    const questions = resolveDraft(draft);
    if (!questions || !['learn','exam'].includes(draft.mode) ||
        !Array.isArray(draft.selected) || !Array.isArray(draft.revealed)) return false;
    stopTimer();
    if (currentPage !== draft.page && Object.hasOwn(titles, draft.page)) go(draft.page);
    const index = Number.isInteger(draft.index) ? Math.min(questions.length - 1, Math.max(0, draft.index)) : 0;
    session = {
      ...draft, questions, index, completed: false,
      selected: questions.map((q, i) => Number.isInteger(draft.selected[i]) && q.o[draft.selected[i]] != null ? draft.selected[i] : null),
      revealed: questions.map((_, i) => draft.mode === 'learn' && draft.revealed[i] === true)
    };
    renderQuestion();
    if (session.mode === 'exam') startTimer();
    return true;
  }
  function renderQuestion(){
    const s=session,q=s.questions[s.index],chosen=s.selected[s.index],reveal=s.revealed[s.index],isExam=s.mode==='exam';
    const keys=answerKeys(q);
    const options=q.o.map((o,i)=>{let cls=chosen===i?'selected':'';if(reveal){if(keys.includes(i))cls='correct';else if(i===chosen)cls='wrong'}return `<button class="option ${cls}" data-option="${i}" ${reveal?'disabled':''}><b>${CIRC[i]||i+1}</b><span>${o}</span></button>`}).join('');
    const nums=s.questions.map((item,i)=>`<button data-jump="${i}" class="${s.selected[i]!==null?'done':''} ${s.revealed[i]&&!isAnswerCorrect(item,s.selected[i])?'wrong':''} ${i===s.index?'current':''}">${i+1}</button>`).join('');
    const flags=`${q.issue?'<span class="badge red">원문 문항 확인</span>':''}${q.reconstructed?'<span class="badge">정의 복원</span>':''}`;
    view.innerHTML=`<div class="quiz-layout"><section class="quiz-main"><div class="quiz-head"><div><span class="eyebrow">${isExam?'EXAM MODE':'STUDY MODE'}</span><h2>${esc(s.title)}</h2></div>${isExam?'<span class="timer" id="timer"></span>':''}</div><article class="question-card"><div class="qmeta"><span>문제 ${s.index+1} / ${s.questions.length} · ${esc(q.c||'전 범위')} · ${esc(q.s||'통합')} ${flags}</span><button class="bookmark ${state.bookmarks.includes(uid(q))?'on':''}" data-bookmark>★</button></div><div class="stem">${q.q}</div><div class="options">${options}</div>${reveal?`<div class="explain"><strong>${isAnswerCorrect(q,chosen)?'정답입니다.':'정답 '+answerLabel(q)}</strong>${esc(q.e)}</div>`:''}</article><div class="quiz-actions"><button class="btn light" data-prev ${s.index===0?'disabled':''}>이전</button>${!isExam&&chosen!==null&&!reveal?'<button class="btn gold" data-check>정답 확인</button>':''}<button class="btn" data-next>${s.index===s.questions.length-1?(isExam?'제출하기':'학습 마치기'):'다음'}</button></div></section><aside class="quiz-side"><div class="side-panel"><h3>문제 바로가기</h3><div class="num-grid">${nums}</div>${isExam?'<button class="btn gold side-submit" data-submit>시험 제출</button>':''}</div></aside></div>`;
    view.querySelector('.side-panel').insertAdjacentHTML('beforeend',
      '<button class="btn light side-submit" data-leave>저장하고 나가기</button>');
    if(isExam)paintTimer();
    view.onclick=quizClick;
  }
  function quizClick(e){
    const s=session;if(!s||s.completed)return;const q=s.questions[s.index];
    if (e.target.closest('[data-leave]')) {
      if (!saveDraft()) return toast('이 브라우저에 진행 상황을 저장하지 못했습니다.');
      go(s.page);
      toast('진행 상황을 저장했습니다.');
      return;
    }
    const ob=e.target.closest('[data-option]');if(ob&&!s.revealed[s.index]){s.selected[s.index]=+ob.dataset.option;if(s.mode==='learn'){s.revealed[s.index]=true;record(q,s.selected[s.index])}saveDraft();renderQuestion();return}
    if(e.target.closest('[data-bookmark]')){const id=uid(q),i=state.bookmarks.indexOf(id);i>=0?state.bookmarks.splice(i,1):state.bookmarks.push(id);save();renderQuestion();return}
    const jump=e.target.closest('[data-jump]');if(jump){s.index=+jump.dataset.jump;saveDraft();renderQuestion();return}
    if(e.target.closest('[data-prev]')){s.index--;saveDraft();renderQuestion();return}
    if(e.target.closest('[data-check]')){s.revealed[s.index]=true;record(q,s.selected[s.index]);saveDraft();renderQuestion();return}
    if(e.target.closest('[data-submit]')){submitExam();return}
    if(e.target.closest('[data-next]')){if(s.index<s.questions.length-1){s.index++;saveDraft();renderQuestion()}else if(s.mode==='exam')submitExam();else finishLearning()}
  }
  function record(q,answer){const id=uid(q);state.answers[id]={id,answer,correct:isAnswerCorrect(q,answer),date:Date.now()};save()}
  function finishLearning() {
    const wrong = session.questions.filter((q, i) => !isAnswerCorrect(q, session.selected[i]));
    session.completed = true;
    removeDraft(session.key);
    showResult(session.questions.length - wrong.length, session.questions.length, wrong);
  }

  function submitExam(timedOut = false) {
    if (!session || session.completed) return;
    const unanswered = session.selected.filter(answer => answer === null).length;
    if (!timedOut && unanswered && !confirm(`아직 ${unanswered}문항을 풀지 않았습니다. 제출할까요?`)) return;
    rememberRemainingTime();
    stopTimer();
    const {round, examId, title, questions, selected, minutes, left, key} = session;
    const date = Date.now();
    const wrong = questions.filter((q, i) => !isAnswerCorrect(q, selected[i]));
    questions.forEach((q, i) => {
      const id = uid(q);
      state.answers[id] = {id, answer: selected[i], correct: isAnswerCorrect(q, selected[i]), date};
    });
    const score = questions.length - wrong.length;
    state.history.unshift({round, examId, title, score, total: questions.length, date, minutes: Math.round(minutes - left / 60)});
    state.history = state.history.slice(0, 100);
    save();
    session.completed = true;
    removeDraft(key);
    showResult(score, questions.length, wrong);
  }
  function showResult(correct,total,wrong){
    const p=pct(correct,total);view.innerHTML=`<section class="result-hero"><span class="eyebrow">SESSION COMPLETE</span><h2>${esc(session.title)} 결과</h2><div class="score-ring" style="--score:${p}%"><strong>${p}%</strong></div><p>${total}문항 중 <b>${correct}문항</b> 정답 · 오답 ${total-correct}문항</p><div><button class="btn gold" data-retry>오답 다시 풀기</button> <button class="btn light" data-home>학습 홈</button></div></section><div class="section-head"><div><h2>오답 확인</h2><p>문제를 눌러 정답과 해설을 확인하세요.</p></div></div><div class="review-list">${wrong.length?wrong.map((q,i)=>`<div class="review-row" data-wrong="${i}"><span class="mark">×</span><div><p>${strip(q.q)}</p><small>${esc(q.c||'전 범위')} · 정답 ${answerLabel(q)}</small></div></div>`).join(''):'<div class="empty">모든 문제를 맞혔습니다.</div>'}</div>`;
    if (session.mode === 'exam') {
      const items = session.questions.map((q, i) =>
        `<li><button class="btn light" data-solution="${i}">${i + 1}번 · ${esc(q.c || '전 범위')}</button></li>`).join('');
      view.insertAdjacentHTML('beforeend', `<details class="panel exam-solutions"><summary>전체 정답·해설 보기</summary>
        <ol class="exam-topics">${items}</ol></details>`);
    }
    view.onclick = event => {
      if (event.target.closest('[data-home]')) return go('dashboard');
      if (event.target.closest('[data-retry]') && wrong.length) {
        return startQuiz(wrong, {title: '오답 다시 풀기', mode: 'learn', key: `retry-${session.key}`});
      }
      const wrongRow = event.target.closest('[data-wrong]');
      if (wrongRow) return showQuestionModal(wrong[+wrongRow.dataset.wrong]);
      const solution = event.target.closest('[data-solution]');
      if (solution) showQuestionModal(session.questions[+solution.dataset.solution]);
    };
  }

  function rememberRemainingTime() {
    if (session?.mode === 'exam' && timerDeadline !== null) {
      session.left = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
    }
  }

  function startTimer() {
    if (document.hidden || timerDeadline !== null || !session || session.completed) return;
    timerDeadline = Date.now() + session.left * 1000;
    function tick() {
      rememberRemainingTime();
      paintTimer();
      if (session.left <= 0) {
        toast('제한시간이 끝나 자동 제출합니다.');
        submitExam(true);
      }
    }
    timerId = setInterval(tick, 1000);
    tick();
  }

  function paintTimer(){const el=document.getElementById('timer');if(el){const m=Math.floor(session.left/60),s=session.left%60;el.textContent=`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;el.style.color=session.left<300?'var(--red)':''}}
  function stopTimer() {
    if (timerId !== null) clearInterval(timerId);
    timerId = null;
    timerDeadline = null;
  }

  function pauseQuiz() {
    saveDraft();
    stopTimer();
  }

  function resumeVisibleExam() {
    if (session?.mode === 'exam' && !session.completed) startTimer();
  }

  window.addEventListener('pagehide', pauseQuiz);
  window.addEventListener('pageshow', resumeVisibleExam);
  window.addEventListener('storage', event => {
    if (event.key !== DRAFT_KEY) return;
    drafts = loadDrafts();
    if (!session && currentPage === 'dashboard') dashboard();
    if (!session && currentPage === 'advanced') advanced();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseQuiz();
    else resumeVisibleExam();
  });
  function review(){
    const map=new Map(bank.all.map(q=>[uid(q),q]));state.customExams.flatMap(x=>x.questions).forEach(q=>map.set(uid(q),q));
    const wrongIds=Object.values(state.answers).filter(x=>!x.correct).map(x=>x.id),wrong=wrongIds.map(id=>map.get(id)).filter(Boolean),marks=state.bookmarks.map(id=>map.get(id)).filter(Boolean);
    view.innerHTML=`<div class="section-head"><div><h2>오답·즐겨찾기</h2><p>기억이 흐려지기 전에 다시 풀어 보세요.</p></div></div><div class="stats"><div class="stat"><small>누적 오답</small><strong>${wrong.length}</strong></div><div class="stat"><small>즐겨찾기</small><strong>${marks.length}</strong></div><div class="stat"><small>시험 기록</small><strong>${state.history.length}</strong></div><div class="stat"><small>누적 정답률</small><strong>${stats().rate}%</strong></div></div><div class="toolbar"><button class="btn danger" data-wrong-start ${wrong.length?'':'disabled'}>오답 전체 풀기</button><button class="btn light" data-mark-start ${marks.length?'':'disabled'}>즐겨찾기 풀기</button></div><div class="review-list">${wrong.length?wrong.slice(0,50).map((q,i)=>`<div class="review-row" data-open="${i}"><span class="mark">×</span><div><p>${strip(q.q)}</p><small>${esc(q.c||'전 범위')} · ${esc(q.s||'통합')}</small></div></div>`).join(''):'<div class="empty">아직 복습할 오답이 없습니다.</div>'}</div>`;
    view.onclick=e=>{if(e.target.closest('[data-wrong-start]')&&wrong.length)startQuiz(wrong,{title:'누적 오답 복습',mode:'learn'});if(e.target.closest('[data-mark-start]')&&marks.length)startQuiz(marks,{title:'즐겨찾기 복습',mode:'learn'});const r=e.target.closest('[data-open]');if(r)showQuestionModal(wrong[+r.dataset.open])};
  }
  function showQuestionModal(q) {
    const keys = answerKeys(q);
    const options = q.o.map((option, i) => `<p ${keys.includes(i) ? 'style="color:var(--green);font-weight:700"' : ''}>${CIRC[i] || i+1} ${esc(option)}</p>`).join('');
    openModal(`<span class="badge">${esc(q.c || '전 범위')}</span><div class="stem">${q.q}</div>${options}<div class="explain"><strong>정답 ${answerLabel(q)}</strong>${esc(q.e)}</div>`);
  }
  function ai(){
    const categories=[...new Set(bank.all.map(q=>q.c).filter(Boolean))].slice(0,30).join(', ');
    const prompt=`당신은 대한민국 민법 채권각론 시험 출제위원입니다. 아래 범위를 바탕으로 중복 없는 4지선다형 모의고사 30문항을 만드세요. 단순 암기, 사례형, 판례형을 균형 있게 구성하고 각 문항에 정확한 정답과 학습용 해설을 붙이세요.\n\n범위: ${categories}\n근거: 사용자가 제공하는 워크북, 연습문제, 강의록만 사용\n\n반드시 설명이나 마크다운 없이 다음 JSON 배열만 출력하세요.\n[{"c":"단원","s":"강의록/워크북","q":"문제","o":["보기1","보기2","보기3","보기4"],"a":0,"e":"해설"}]\n\na는 정답 보기의 0부터 시작하는 위치입니다. 법령 개정 가능성이 있는 내용은 제공 자료의 학기 기준을 따르세요.`;
    view.innerHTML=`<section class="panel ai-panel"><span class="eyebrow">CHATGPT WORKFLOW</span><h2>AI 모의고사 출제 센터</h2><p>API 키를 웹페이지에 저장하지 않고 ChatGPT 결과를 안전하게 가져오는 방식입니다.</p><div class="ai-steps"><div class="ai-step"><b>1. 자료와 프롬프트 전달</b><span>강의록 PDF를 ChatGPT에 첨부하고 아래 프롬프트를 사용합니다.</span></div><div class="ai-step"><b>2. JSON 결과 복사</b><span>ChatGPT가 만든 문제 배열을 그대로 복사합니다.</span></div><div class="ai-step"><b>3. 시험으로 가져오기</b><span>검증 후 사용자 모의고사로 영구 저장됩니다.</span></div></div><label><b>출제 프롬프트</b></label><textarea id="prompt" readonly>${esc(prompt)}</textarea><p><button class="btn light" data-copy>프롬프트 복사</button></p><hr style="border:0;border-top:1px solid var(--line);margin:26px 0"><label><b>ChatGPT 결과(JSON)</b></label><textarea id="jsonInput" placeholder='[{"c":"계약총론", ...}]'></textarea><p><input class="search" id="customTitle" placeholder="시험 이름 (예: 강의록 기반 모의고사 21회)"><button class="btn gold" data-import>검증 후 시험 추가</button></p></section>`;
    view.onclick=async e=>{if(e.target.closest('[data-copy]')){await navigator.clipboard.writeText(prompt);toast('출제 프롬프트를 복사했습니다.')};if(e.target.closest('[data-import]'))importExam()};
  }
  function importExam(){
    try{let text=document.getElementById('jsonInput').value.trim().replace(/^```(?:json)?|```$/g,'').trim(),questions=JSON.parse(text);if(!Array.isArray(questions)||questions.length<5)throw Error('최소 5문항이 필요합니다.');questions.forEach((q,i)=>{if(!q.q||!Array.isArray(q.o)||q.o.length<2||!Number.isInteger(q.a)||q.a<0||q.a>=q.o.length||!q.e)throw Error(`${i+1}번 문항 형식이 올바르지 않습니다.`);q.id=`ai_${Date.now()}_${i}`});const title=document.getElementById('customTitle').value.trim()||`AI 모의고사 ${state.customExams.length+1}`;state.customExams.push({title,questions,date:Date.now()});save();toast(`${questions.length}문항을 추가했습니다.`);setTimeout(()=>go('mock'),500)}catch(err){alert('가져오기 실패: '+err.message)}}
  function openModal(html){document.getElementById('modalBody').innerHTML=html;document.getElementById('modal').classList.add('open');document.getElementById('modal').setAttribute('aria-hidden','false')}
  function closeModal(){document.getElementById('modal').classList.remove('open');document.getElementById('modal').setAttribute('aria-hidden','true')}
  document.getElementById('modalClose').onclick=closeModal;document.getElementById('modal').onclick=e=>{if(e.target.id==='modal')closeModal()};
  updateSide();go('dashboard');initCloud();
})();
