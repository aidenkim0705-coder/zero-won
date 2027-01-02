// 화면에서 도는 부분: 손잡이, 영수증, 결과 뒤 할 일, 내 장부.
// 뽑기 계산은 gacha.mjs의 함수를 그대로 씀(빌드가 이 파일 앞에 붙여 넣음).
(function () {
  var D = JSON.parse(document.getElementById('zw-data').textContent);
  var $ = function (s) { return document.querySelector(s); };
  var on = function (s, ev, fn) { var el = $(s); if (el) el.addEventListener(ev, fn); };
  var num = function (s) { var el = $(s); return el && el.value !== '' ? +String(el.value).replace(/[^\d.]/g, '') : NaN; };
  var KEY = 'zero-won:v1';

  // 저장소가 막힌 브라우저(사생활 보호 모드 등)에서도 돌아가게
  var mem = {};
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return mem; }
  }
  function save(v) {
    mem = v;
    try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
  function say(text) { var m = $('#msg'); if (m) m.textContent = text || ''; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- 내 장부(모든 페이지) ----------
  function drawLedger() {
    var L = load();
    var mini = $('#mini-led');
    if (mini) mini.textContent = '내 장부: 영수증 ' + (L.runs || 0) + '장 · 참은 돈 ' + won(L.skipped || 0) + '원';
    var box = $('#ledger-body');
    if (!box) return;
    var list = L.receipts || [];
    if (!list.length && !L.budget && !L.skipped) {
      box.innerHTML = '<p>아직 돌린 적 없음. 한 번 돌리면 지난 영수증과 참은 돈이 여기 남음.</p>';
      return;
    }
    var h = '<dl>';
    list.forEach(function (r, i) { h += '<dt>' + (i ? '' : '지난번 ') + esc(r.game) + ' <small>' + esc(r.at) + '</small></dt><dd>' + r.n + '번 · ' + won(r.cost) + '원어치</dd>'; });
    if (L.budget) h += '<dt>이번 달 한도</dt><dd>' + won(L.budget) + '원</dd>';
    h += '<dt>지르지 않고 참은 돈</dt><dd>' + won(L.skipped || 0) + '원</dd>';
    h += '<dt>끝까지 돌려 본 횟수</dt><dd>' + (L.runs || 0) + '번</dd></dl>';
    box.innerHTML = h;
  }
  drawLedger();

  // ---------- 내가 깐 게임 찾기(분야 페이지) ----------
  // 이름을 치면 맞는 게임이 줄로 나오고, 맞는 게임이 없으면 없다고 알리고 다음에 할 일을 보여 줌(빈 결과)
  function drawFind() {
    var box = $('#find'), out = $('#find-out'), ol = $('#find-list');
    if (!box || !out || !ol || !D.find) return;
    var q = box.value.replace(/\s+/g, '').toLowerCase();
    if (!q) { ol.hidden = true; ol.innerHTML = ''; out.textContent = D.weeks + '주 동안 AI 답 3편 이상에 나온 게임 ' + D.find.length + '개 가운데서 찾음.'; return; }
    var hit = D.find.filter(function (g) { return (g.n + ' ' + g.a).replace(/\s+/g, '').toLowerCase().indexOf(q) >= 0; });
    if (!hit.length) {
      ol.hidden = true; ol.innerHTML = '';
      out.innerHTML = '빈 결과: "' + esc(box.value.trim()) + '"는 AI 답 3편 이상에 나온 게임 ' + D.find.length + '개 안에 없음. 줄임말 말고 게임 이름으로 다시 찾거나 아래 목록에서 고르면 됨. 공개 확률을 읽어 둔 게임 ' + D.ruled + '개는 <a href="' + D.home + '">첫 화면</a>에서 바로 돌려 볼 수 있음.';
      return;
    }
    out.textContent = '"' + box.value.trim() + '"로 찾은 게임 ' + hit.length + '개.';
    ol.hidden = false;
    ol.innerHTML = hit.slice(0, 12).map(function (g) {
      return '<li><a class="name" href="' + g.u + '">' + esc(g.n) + '</a><span class="max">AI 답 ' + g.c + '편</span><span class="meta">' + esc(g.w) + ' · ' + (g.m ? '공개 확률로 바로 돌려 봄' : '확률 숫자 셋을 넣어 돌려 봄') + ' · <a class="src" href="' + g.e + '" rel="noopener">GenRank.com의 ' + esc(g.n) + ' 페이지</a></span></li>';
    }).join('');
  }
  on('#find', 'input', drawFind);

  if (!D.rule) return; // 기계가 없는 페이지(질문, 분야)는 여기까지

  var rule = D.rule;
  var custom = !!rule.custom; // 확률표를 못 옮겨 적은 게임: 내가 넣은 숫자로 돌림
  var ready = !custom;
  var rnd = Math.random;
  var st = newState();
  var started = false;
  var pack = { price: rule.pack.price, amount: rule.pack.amount };
  var BTN = ['#p1', '#p10', '#pall'];

  function perPull() { return pricePerPull(rule, pack); }
  function lock(v) { BTN.forEach(function (s) { $(s).disabled = v; }); }

  // ---------- 영수증 ----------
  function drawReceipt() {
    var rows = receiptRows(st), h = '';
    h += '<h3>천장까지 0원</h3><p class="sub2">' + esc(rule.title) + ' · ' + esc(rule.banner) + '</p><hr>';
    if (!ready) h += '<div class="r"><span>숫자 셋을 넣으면</span><span>여기에 찍힘</span></div>';
    else if (!rows.length) h += '<div class="r"><span>아직 0번</span><span>손잡이를 돌리면 찍힘</span></div>';
    rows.forEach(function (r) {
      if (r.kind === 'miss') {
        var c = r.to - r.from + 1;
        h += '<div class="r"><span>' + (c > 1 ? r.from + '~' + r.to : r.to) + '번째 꽝</span><span>' + c + '번</span></div>';
      } else {
        h += '<div class="r hit"><span>' + r.n + '번째 ' + esc(rule.top) + (r.forced ? ' (보장)' : '') + '</span><span>' + (custom ? '나옴' : r.featured ? '픽업' : '픽업 아님') + '</span></div>';
      }
    });
    h += '<hr><div class="r"><span>돌린 횟수</span><b>' + st.n + '번</b></div>';
    if (!custom) h += '<div class="r"><span>' + esc(rule.unit.name) + '</span><b>' + won(st.n * rule.unit.perPull) + '개</b></div>';
    h += '<div class="r big"><span>실제였다면</span><span>' + (ready ? won(st.n * perPull()) : 0) + '원</span></div>';
    h += '<div class="r big zero"><span>낸 돈</span><span>0원</span></div>';
    if (st.done) h += '<hr><div class="r"><span>' + esc(rule.want) + '</span><b>나옴</b></div>';
    else if (st.owed) h += '<hr><div class="r"><span>다음 ' + esc(rule.top) + '</span><b>반드시 픽업</b></div>';
    h += '<hr><p class="said">' + D.saidLine + '</p>';
    $('#paper').innerHTML = h;
    $('#count').firstChild.nodeValue = st.n + '번째';
    $('#left').textContent = st.done ? '끝. 아래 영수증 확인' : !ready ? '숫자를 넣으면 시작' : isFinite(rule.hardPity) ? '보장까지 ' + (rule.hardPity - st.since) + '번' : '보장 없음';
  }

  var dropEl = $('#drop');
  function one(quiet) {
    if (st.done || !ready) return null;
    if (!started) { started = true; var sn = $('#sample-note'); if (sn) sn.hidden = true; }
    var r = pull(rule, st, rnd);
    if (!quiet) {
      dropEl.setAttribute('fill', r.top ? (r.featured ? '#f2b632' : '#c9371f') : '#d9d2c3');
      dropEl.classList.remove('go'); void dropEl.getBoundingClientRect(); dropEl.classList.add('go');
      if (navigator.vibrate) navigator.vibrate(r.top ? [60, 40, 120] : 12);
      tick(r.top);
    }
    if (st.done) finish();
    return r;
  }
  function many(k) {
    if (!ready) { say('먼저 위 칸에 숫자 셋을 넣어야 돌아감.'); return; }
    for (var i = 0; i < k && !st.done; i++) one(i < k - 1);
    drawReceipt();
    if (!st.done && k >= 1000) say('1,000번을 돌려도 안 나옴. 실제였다면 ' + won(st.n * perPull()) + '원. 더 돌리려면 한 번 더 누름.');
  }
  function finish() {
    var L = load();
    L.runs = (L.runs || 0) + 1;
    L.receipts = [{ game: rule.title, n: st.n, cost: Math.round(st.n * perPull()), at: new Date().toISOString().slice(0, 10) }].concat(L.receipts || []).slice(0, 5);
    var ok = save(L);
    drawLedger();
    lock(true);
    $('#again').hidden = false;
    say(st.n + '번째에 ' + rule.want + ' 나옴. 실제였다면 ' + won(st.n * perPull()) + '원.' + (ok ? '' : ' 이 브라우저는 저장이 막혀 있어 장부는 이 화면에서만 보임.'));
    var t = $('#receipt'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function reset() {
    st = newState(); started = ready;
    lock(!ready);
    $('#again').hidden = true; say(''); drawReceipt();
  }

  // ---------- 소리(켰을 때만) ----------
  var ac = null, soundOn = false;
  function tick(top) {
    if (!soundOn) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = top ? 'triangle' : 'square';
      o.frequency.value = top ? 880 : 180;
      g.gain.setValueAtTime(0.08, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + (top ? 0.5 : 0.06));
      o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + (top ? 0.5 : 0.07));
    } catch (e) { soundOn = false; }
  }

  // ---------- 손잡이: 손가락으로 한 바퀴 돌리면 한 번 ----------
  var knob = $('#knob'), svg = $('#cab'), turn = 0, shown = 0, last = null;
  function angleOf(ev) {
    var b = knob.getBoundingClientRect();
    return Math.atan2(ev.clientY - (b.top + b.height / 2), ev.clientX - (b.left + b.width / 2)) * 180 / Math.PI;
  }
  function addTurn(d) {
    turn += Math.abs(d); shown += d;
    knob.style.transform = 'rotate(' + shown + 'deg)';
    if (!ready && turn >= 360) { turn = 0; say('먼저 위 칸에 숫자 셋을 넣어야 돌아감.'); return; }
    while (turn >= 360 && !st.done) { turn -= 360; one(false); drawReceipt(); }
  }
  svg.addEventListener('pointerdown', function (ev) { last = angleOf(ev); svg.setPointerCapture(ev.pointerId); ev.preventDefault(); });
  svg.addEventListener('pointermove', function (ev) {
    if (last === null) return;
    var a = angleOf(ev), d = a - last;
    if (d > 180) d -= 360; if (d < -180) d += 360;
    last = a; addTurn(d);
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { svg.addEventListener(n, function () { last = null; }); });

  // ---------- 방향 센서 켜기(폰 돌리기, 엎어 두기가 같이 씀) ----------
  var NO_SENSOR = '화면의 손잡이를 손가락으로 돌리거나 아래 단추를 누르면 똑같이 됨.';
  function withSensor(start, fail) {
    if (typeof DeviceOrientationEvent === 'undefined') { say('이 기기에는 방향 센서가 없음. ' + NO_SENSOR); return; }
    function go() {
      var got = false;
      var probe = function (ev) { if (ev.alpha !== null && ev.alpha !== undefined || ev.beta !== null && ev.beta !== undefined) got = true; };
      window.addEventListener('deviceorientation', probe);
      start();
      setTimeout(function () {
        window.removeEventListener('deviceorientation', probe);
        if (!got) { fail(); say('이 기기는 방향 센서 값을 주지 않음. ' + NO_SENSOR); }
      }, 1500);
    }
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(function (r) {
        if (r === 'granted') go(); else say('방향 센서 허용이 꺼져 있음. ' + NO_SENSOR);
      }).catch(function () { say('방향 센서를 켜지 못함. ' + NO_SENSOR); });
    } else go();
  }

  // ---------- 폰 돌리기: 책상에 눕혀 한 바퀴 돌리면 한 번 ----------
  var prevAlpha = null, tiltOn = false;
  function onTilt(ev) {
    if (ev.alpha === null || ev.alpha === undefined) return;
    if (prevAlpha !== null) {
      var d = ev.alpha - prevAlpha;
      if (d > 180) d -= 360; if (d < -180) d += 360;
      if (Math.abs(d) < 60) addTurn(-d);
    }
    prevAlpha = ev.alpha;
  }
  function tiltOff() { window.removeEventListener('deviceorientation', onTilt); tiltOn = false; $('#tilt').textContent = '폰 돌려서 뽑기'; }
  on('#tilt', 'click', function () {
    if (tiltOn) { tiltOff(); say(''); return; }
    var btn = this;
    withSensor(function () {
      window.addEventListener('deviceorientation', onTilt);
      tiltOn = true; prevAlpha = null; btn.textContent = '폰 돌리기 끄기';
      say('폰을 책상에 눕히고 손잡이처럼 한 바퀴 돌리면 한 번 뽑힘.');
    }, tiltOff);
  });

  // ---------- 엎어 두기: 결제창에서 손을 떼고 폰을 엎어 두면, 그동안 기계가 대신 끝까지 돌림 ----------
  var flipOn = false, faceDown = false, flipTimer = null;
  function flipStep() {
    if (!ready || st.done) { clearInterval(flipTimer); flipTimer = null; return; }
    one(true);
    if (st.done) {
      clearInterval(flipTimer); flipTimer = null;
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]); // 끝났으니 뒤집어 보라는 신호
      tick(true); drawReceipt();
    } else if (navigator.vibrate) navigator.vibrate(8);
  }
  function onFlip(ev) {
    if (ev.beta === null || ev.beta === undefined) return;
    var down = Math.abs(ev.beta) > 140; // 화면이 바닥을 봄
    if (down && !faceDown) { faceDown = true; if (!flipTimer && ready && !st.done) flipTimer = setInterval(flipStep, 120); }
    else if (!down && faceDown) { faceDown = false; clearInterval(flipTimer); flipTimer = null; drawReceipt(); if (!st.done && ready) say(st.n + '번째까지 돌림. 다시 엎어 두면 이어서 돌림.'); }
  }
  function flipOff() { window.removeEventListener('deviceorientation', onFlip); clearInterval(flipTimer); flipTimer = null; flipOn = false; faceDown = false; $('#flip').textContent = '폰 엎어 두기'; }
  on('#flip', 'click', function () {
    if (flipOn) { flipOff(); say(''); return; }
    if (!ready) { say('먼저 위 칸에 숫자 셋을 넣어야 돌아감.'); return; }
    var btn = this;
    withSensor(function () {
      window.addEventListener('deviceorientation', onFlip);
      flipOn = true; btn.textContent = '엎어 두기 끄기';
      say('결제창에서 손을 떼고 폰을 엎어 둠. 그동안 대신 끝까지 돌리고, 길게 울리면 뒤집어서 영수증을 봄.');
    }, flipOff);
  });

  on('#sound', 'click', function () { soundOn = !soundOn; this.textContent = soundOn ? '소리 끄기' : '소리 켜기'; if (soundOn) tick(false); });

  on('#p1', 'click', function () { if (!ready) { say('먼저 위 칸에 숫자 셋을 넣어야 돌아감.'); return; } one(false); drawReceipt(); });
  on('#p10', 'click', function () { many(10); });
  on('#pall', 'click', function () { many(1000); });
  on('#again', 'click', reset);

  // ---------- 내 결제창 가격(확률표가 있는 게임) ----------
  function readPack() {
    var p = num('#pk-price'), a = num('#pk-amount'), k = num('#pk-per');
    if (!(p > 0) || !(a > 0) || !(k > 0)) { say('가격과 개수는 0보다 큰 숫자로 넣어야 계산됨.'); return; }
    pack = { price: p, amount: a }; rule.unit.perPull = k; say('');
    $('#per').textContent = won(perPull());
    if (started) drawReceipt(); else $('#sample-cost').textContent = won(D.sampleN * perPull());
    drawBudget();
  }
  on('#pk-price', 'input', readPack);
  on('#pk-amount', 'input', readPack);
  on('#pk-per', 'input', readPack);

  // ---------- 내가 넣은 숫자로 돌리기(확률표가 없는 게임) ----------
  function readCustom(quiet) {
    var r = num('#c-rate'), h = num('#c-pity'), p = num('#c-price'), out = $('#c-out');
    if (!(r > 0 && r <= 100) || !(h >= 0) || !(p > 0)) {
      ready = false; lock(true);
      if (!quiet) out.textContent = '확률은 0보다 크고 100 이하, 천장은 0 이상, 1번 값은 0보다 큰 숫자여야 돌아감.';
      drawReceipt(); return;
    }
    var H = h >= 1 ? Math.round(h) : Infinity, b = r / 100;
    rule = Object.assign({}, D.rule, { baseRate: b, hardPity: H, featuredRate: 1 });
    pack = { price: p, amount: 1 };
    ready = true; st = newState(); started = false; lock(false); $('#again').hidden = true;
    var mean = isFinite(H) ? (1 - Math.pow(1 - b, H)) / b : 1 / b;
    var reach = isFinite(H) ? Math.pow(1 - b, H - 1) * 100 : 0;
    out.textContent = '평균 ' + Math.round(mean) + '번, 약 ' + won(mean * p) + '원.' + (isFinite(H) ? ' 천장 ' + H + '번째까지 가는 사람은 100명 중 ' + Math.round(reach) + '명, 그때 ' + won(H * p) + '원.' : ' 천장이 없어 끝이 정해져 있지 않음.');
    var L = load(); L.custom = L.custom || {}; L.custom[D.slug] = { r: r, h: h, p: p }; save(L);
    say(''); drawReceipt(); drawBudget();
  }
  if (custom) {
    var saved = (load().custom || {})[D.slug];
    if (saved) { $('#c-rate').value = saved.r; $('#c-pity').value = saved.h; $('#c-price').value = saved.p; }
    ['#c-rate', '#c-pity', '#c-price'].forEach(function (s) { on(s, 'input', function () { readCustom(false); }); });
    readCustom(true);
  }

  // ---------- 결과 뒤 할 일 ----------
  function costNow() { return ready ? Math.round((started ? st.n : D.sampleN || 0) * perPull()) : 0; }
  function drawBudget() {
    var L = load(), out = $('#budget-out');
    if (!out) return;
    if (!L.budget || !ready) { out.textContent = '한도를 정해 두면 그 돈으로 몇 번인지, 보장까지 몇 달인지 나옴.'; return; }
    var k = Math.floor(L.budget / perPull());
    out.textContent = won(L.budget) + '원이면 ' + k + '번. ' + (isFinite(rule.hardPity) ? rule.hardPity + '번째 보장까지는 ' + (k > 0 ? Math.ceil(rule.hardPity / k) + '달 치' : '한 번도 못 미침') + '.' : '보장이 없어 몇 달이 걸릴지 정해져 있지 않음.');
  }
  on('#budget-save', 'click', function () {
    var v = num('#budget');
    if (!(v >= 0)) { say('한도는 숫자로 넣어야 저장됨. 0도 됨.'); return; }
    var L = load(); L.budget = Math.round(v);
    say(save(L) ? '이번 달 한도 ' + won(v) + '원 저장함.' : '이 브라우저는 저장이 막혀 있어 이 화면에서만 기억함.');
    drawBudget(); drawLedger();
  });
  on('#skip', 'click', function () {
    var c = costNow();
    if (!c) { say('먼저 한 번 돌려 봐야 참은 돈이 계산됨.'); return; }
    var L = load(); L.skipped = (L.skipped || 0) + c; save(L); drawLedger();
    say('참은 돈에 ' + won(c) + '원 더함. 장부에 쌓임.');
  });
  on('#share', 'click', function () {
    var n = started ? st.n : D.sampleN || 0;
    if (!n) { say('먼저 한 번 돌려 봐야 보낼 영수증이 생김.'); return; }
    var text = rule.title + ' ' + rule.want + ': 0원으로 돌려 보니 ' + n + '번' + (st.done || !started ? '째에 나옴' : '째까지 안 나옴') + '. 실제였다면 ' + won(n * perPull()) + '원. ' + D.shareFact + ' ' + D.url;
    if (navigator.share) { navigator.share({ title: '천장까지 0원', text: text }).catch(function () {}); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { say('영수증 글을 복사함. 붙여 넣어 보내면 됨.'); }, function () { say('복사가 막혀 있음. 길게 눌러 직접 복사: ' + text); });
    else say('복사가 막혀 있음. 길게 눌러 직접 복사: ' + text);
  });
  on('#ask', 'click', function () {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(D.ask).then(function () { say('되물을 문장을 복사함. 쓰던 AI에 붙여 넣으면 됨.'); }, function () { say('복사가 막혀 있음. 아래 문장을 길게 눌러 직접 복사.'); });
    else say('복사가 막혀 있음. 아래 문장을 길게 눌러 직접 복사.');
  });
  on('#ics', 'click', function () {
    var d = rule.event.ends.replace(/-/g, ''), next = new Date(rule.event.ends + 'T00:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
    var d2 = next.toISOString().slice(0, 10).replace(/-/g, '');
    var body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//zero-won//KO', 'BEGIN:VEVENT', 'UID:' + d + '-' + D.slug + '@zero-won',
      'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', 'DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + d2,
      'SUMMARY:' + rule.title + ' 픽업 끝나는 날. 지르기 전에 0원으로 먼저 돌려 보기', 'DESCRIPTION:' + D.url, 'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:내일 픽업 끝', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
    a.download = 'pickup-' + D.slug + '.ics'; document.body.appendChild(a); a.click(); a.remove();
    say('달력 파일을 받음. 열면 픽업 끝나는 날과 전날 알림이 들어감.');
  });

  var L0 = load(); if (L0.budget && $('#budget')) $('#budget').value = L0.budget;
  drawBudget();
})();
