/* emp-docs.js — រូបតូចអត្តសញ្ញាណប័ណ្ណ (bucket ឯកជន contract-files/empdocs/<id>/) */
(function () {
  const BUCKET = 'contract-files';
  const SIDES = { front: 'អត្តសញ្ញាណប័ណ្ណ (មុខ)', back: 'អត្តសញ្ញាណប័ណ្ណ (ក្រោយ)' };
  const store = () => supabaseClient.storage.from(BUCKET);

  async function fill(box) {
    const dir = `empdocs/${box.dataset.empdocs}`;
    const { data: files, error } = await store().list(dir);
    if (error) { box.textContent = 'ផ្ទុកឯកសារមិនបាន៖ ' + error.message; return; }
    box.innerHTML = '';
    for (const [side, label] of Object.entries(SIDES)) {
      const card = document.createElement('div');
      card.style.cssText = 'width:170px;text-align:center';
      card.innerHTML = `<div style="height:108px;border:1px dashed #94a3b8;border-radius:10px;overflow:hidden;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#94a3b8">➕ បញ្ចូលរូប</div>
        <div style="font-size:.75rem;margin:4px 0">${label}</div><input type="file" accept="image/jpeg,image/png,image/webp" hidden>`;
      const frame = card.firstElementChild, input = card.querySelector('input');
      let url = '';
      if ((files || []).some(f => f.name === side)) {
        const { data } = await store().createSignedUrl(`${dir}/${side}`, 600);
        if (data) {
          url = data.signedUrl;
          frame.innerHTML = '<img alt="" style="width:100%;height:100%;object-fit:cover">';
          frame.firstElementChild.src = url;
          const change = document.createElement('button');
          change.type = 'button'; change.className = 'secondary'; change.textContent = 'ប្តូររូប';
          change.onclick = () => input.click();
          card.appendChild(change);
        }
      }
      frame.onclick = () => (url ? window.open(url, '_blank', 'noopener') : input.click());
      input.onchange = async () => {
        const f = input.files[0];
        if (!f) return;
        if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 5 * 1048576) return customAlert('ត្រូវជារូប JPG, PNG ឬ WEBP មិនលើស 5 MB');
        frame.textContent = 'កំពុងផ្ញើ...';
        const { error: err } = await store().upload(`${dir}/${side}`, f, { contentType: f.type, upsert: true });
        if (err) customAlert('ផ្ញើរូបមិនបាន៖ ' + err.message);
        fill(box);
      };
      box.appendChild(card);
    }
  }

  new MutationObserver(() => {
    document.querySelectorAll('[data-empdocs]:not([data-ready])').forEach(box => { box.dataset.ready = '1'; fill(box); });
  }).observe(document.body, { childList: true, subtree: true });
})();
