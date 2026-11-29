// Only appearance is needed before paint. Never rewrite someone's records on startup.
export const storageRepairScript = `(function(){try{
  var saved=JSON.parse(localStorage.getItem('selfsync-settings')||'null'),s=saved&&saved.state;
  if(!s)return;
  var root=document.documentElement;
  root.classList.toggle('dark',s.theme!=='light'&&(s.theme!=='system'||matchMedia('(prefers-color-scheme: dark)').matches));
  root.lang=s.language==='en'?'en':'bn';
}catch(e){}})();`
