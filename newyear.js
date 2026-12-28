/* newyear.js — background slider ឆ្នាំថ្មី លើទំព័រ login
   ចង់ប្រើរូបផ្ទាល់ខ្លួន៖ ដាក់ icon/newyear1.jpg, newyear2.jpg, newyear3.jpg */
(function () {
  const END = new Date('2027-01-31T23:59:59+07:00');   // ផុតពេលនេះ បិទដោយស្វ័យប្រវត្តិ
  if (Date.now() > END) return;

  const SLIDES = [
    { text: '🎆 រីករាយឆ្នាំថ្មី 2027', bg: 'linear-gradient(160deg,#0b1026,#2b1b5a 60%,#7b2d6b)' },
    { text: '✨ Happy New Year 2027', bg: 'linear-gradient(160deg,#04262b,#0d6b6b 60%,#0284c7)' },
    { text: '🎉 សូមជូនពរ សុខភាពល្អ និងជោគជ័យ', bg: 'linear-gradient(160deg,#2a0a12,#8a1c32 60%,#d97706)' },
  ];
  const style = document.createElement('style');
  style.textContent = `
    #nyBg{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none}
    #nyBg>.s{position:absolute;inset:0;opacity:0;transition:opacity 1.5s;background-size:cover;background-position:center}
    #nyBg>.s.on{opacity:1}
    #nyBg p{position:absolute;left:50%;bottom:24%;transform:translateX(-50%);width:max-content;max-width:92%;margin:0;padding:10px 26px;border-radius:999px;background:rgba(10,8,30,.55);border:1px solid rgba(255,209,102,.6);text-align:center;color:#fff;font-size:clamp(1.15rem,4vw,2rem);font-weight:700;text-shadow:0 2px 10px #000}
    #nyBg i{position:absolute;width:6px;height:6px;border-radius:50%;opacity:0;animation:nyPop 2.4s ease-out infinite;
      box-shadow:0 -40px #ffd166,28px -28px #ff6b6b,40px 0 #4cc9f0,28px 28px #c77dff,0 40px #80ed99,-28px 28px #ffd166,-40px 0 #ff6b6b,-28px -28px #4cc9f0}
    @keyframes nyPop{0%{transform:scale(0);opacity:1}70%{opacity:1}100%{transform:scale(2);opacity:0}}
    @media (prefers-reduced-motion:reduce){#nyBg i{display:none}}
    #adminGate,body.ny-on .portal{position:relative;z-index:1}`;
  document.head.appendChild(style);

  const box = document.createElement('div');
  box.id = 'nyBg';
  SLIDES.forEach((s, i) => {
    const d = document.createElement('div');
    d.className = 's' + (i ? '' : ' on');
    d.style.backgroundImage = s.bg;
    d.innerHTML = `<p>${s.text}</p>`;
    const img = new Image();                       // ប្រើរូប បើមាន
    img.onload = () => { d.style.backgroundImage = `url(${img.src})`; };
    img.src = `icon/newyear${i + 1}.jpg`;
    box.appendChild(d);
  });
  for (let i = 0; i < 7; i++) {
    const f = document.createElement('i');
    f.style.cssText = `left:${8 + i * 13}%;top:${10 + (i * 37) % 55}%;animation-delay:${(i * 0.7) % 2.4}s`;
    box.appendChild(f);
  }
  document.body.prepend(box);

  let at = 0;
  setInterval(() => {
    const slides = box.querySelectorAll('.s');
    slides[at].classList.remove('on');
    at = (at + 1) % slides.length;
    slides[at].classList.add('on');
  }, 5000);

  // បង្ហាញតែពេលនៅទំព័រ login
  const sync = () => {
    const gate = document.getElementById('adminGate');
    const pw = document.getElementById('loginPassword');
    const seen = id => { const el = document.getElementById(id); return !!(el && el.getClientRects().length); };
    // admin៖ បង្ហាញតែពេលឃើញប្រអប់ login ពិត ហើយកម្មវិធីមិនទាន់បើក
    const show = gate ? seen('adminLoginCard') && !seen('mainContainer') : !!(pw && pw.offsetParent);
    box.style.display = show ? '' : 'none';
    document.body.classList.toggle('ny-on', show);
  };
  sync();
  setInterval(sync, 400);
})();
