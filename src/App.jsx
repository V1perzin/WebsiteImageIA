import React, { useEffect, useMemo, useRef, useState } from 'react';

function uid() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

// LocalStorage keys
const LS_ITEMS   = 'aiGallery.items';
const LS_CATS    = 'aiGallery.categories';
const LS_THEME   = 'aiGallery.theme';
const LS_USERS   = 'aiGallery.users';     // map: username -> {name, dob, password?, avatarDataUrl?}
const LS_SESSION = 'aiGallery.session';   // {user: username}
const LS_SETTINGS= 'aiGallery.settings';  // {ageRule: 'digit-sum' | 'age-years'}

// Helpers
function sumDigits(str) { return (str || '').replace(/\D/g, '').split('').reduce((s, d) => s + Number(d), 0); }
function isAdultByDigitSum(dobStr) { return sumDigits(dobStr) >= 18; }
function ageYears(dobStr) {
  if (!dobStr) return 0;
  const d = new Date(dobStr + 'T00:00:00');
  const t = new Date();
  let a = t.getFullYear() - d.getFullYear();
  const m = t.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < d.getDate())) a--;
  return a;
}
function isAdultByYears(dobStr) { return ageYears(dobStr) >= 18; }
function computeAdult(profile, settings) {
  if (!profile?.dob) return false;
  const rule = settings?.ageRule || 'digit-sum';
  return rule === 'age-years' ? isAdultByYears(profile.dob) : isAdultByDigitSum(profile.dob);
}

function Chip({ active, children, onClick }) {
  return (
    <button
      onClick={onClick}
      className={
        "px-3 py-1 rounded-full text-sm border transition " +
        (active
          ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
          : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100 dark:bg-neutral-800 dark:text-neutral-200 dark:border-neutral-700 dark:hover:bg-neutral-700")
      }
    >
      {children}
    </button>
  );
}

function Modal({ open, title, children, onClose }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white dark:bg-neutral-900 rounded-2xl shadow-xl w-full max-w-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button onClick={onClose} className="px-2 py-1 rounded-lg text-sm border dark:border-neutral-700">Fechar</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Comments UI
function CommentList({ comments, currentUser, onDelete }) {
  if (!comments.length) return <div className="text-xs text-gray-500 dark:text-neutral-400">Seja o primeiro a comentar!</div>;
  return (
    <div className="space-y-2">
      {comments.map(c => (
        <div key={c.id} className="flex items-start justify-between gap-3 bg-gray-50 dark:bg-neutral-800/50 px-3 py-2 rounded-lg">
          <div className="flex items-start gap-2">
            {c.avatarDataUrl ? <img src={c.avatarDataUrl} className="w-6 h-6 rounded-full object-cover mt-0.5" /> : <div className="w-6 h-6 rounded-full bg-gray-300 dark:bg-neutral-700 mt-0.5" />}
            <div>
              <div className="text-xs font-semibold">{c.author || 'Anônimo'} {c.user && c.user === currentUser ? '(você)' : ''}</div>
              <div className="text-sm whitespace-pre-wrap break-words">{c.text}</div>
              <div className="text-[10px] text-gray-500">{new Date(c.createdAt).toLocaleString()}</div>
            </div>
          </div>
          {currentUser && c.user === currentUser && (
            <button onClick={() => onDelete(c.id)} className="text-xs px-2 py-1 rounded border dark:border-neutral-700 hover:bg-gray-100 dark:hover:bg-neutral-700">Excluir</button>
          )}
        </div>
      ))}
    </div>
  );
}
function CommentForm({ currentUser, onSubmit, onNeedLogin }) {
  const [text, setText] = useState('');
  function submit(e) {
    e.preventDefault();
    if (!currentUser) { onNeedLogin?.(); return; }
    const t = (text || '').trim(); if (!t) return;
    onSubmit(t); setText('');
  }
  return (
    <form onSubmit={submit} className="mt-2 flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          value={text}
          onChange={(e)=>setText(e.target.value)}
          placeholder={currentUser ? "Escreva um comentário…" : "Faça login para comentar…"}
          className="flex-1 px-2 py-1 rounded-lg border text-sm dark:border-neutral-700 dark:bg-neutral-900"
          required={!!currentUser}
        />
        <button type="submit" className="px-3 py-1 rounded-lg border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800">
          Enviar
        </button>
      </div>
    </form>
  );
}

export default function App() {
  // Data
  const [items, setItems] = useState([]); // {id,name,dataUrl,cats,createdAt,order,likesBy: string[], comments:[{id,user,author,avatarDataUrl,text,createdAt}]}
  const [categories, setCategories] = useState(["Carros", "Jogos", "+18"]);

  // UI + filters
  const [query, setQuery] = useState("");
  const [activeCats, setActiveCats] = useState([]);
  const [matchAll, setMatchAll] = useState(false);
  const [sortBy, setSortBy] = useState("custom"); // custom | new | old | name
  const fileInputRef = useRef(null);
  const dirInputRef = useRef(null);

  // Theme
  const [dark, setDark] = useState(() => (typeof localStorage !== 'undefined' ? localStorage.getItem(LS_THEME) === 'dark' : false));

  // Users + session + settings
  const [users, setUsers] = useState({}); // username -> {name, dob, password?, avatarDataUrl?}
  const [session, setSession] = useState(null); // {user: username}
  const [settings, setSettings] = useState({ ageRule: 'digit-sum' });
  const [loginOpen, setLoginOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Load
  useEffect(() => {
    try {
      const rawI = localStorage.getItem(LS_ITEMS);
      const rawC = localStorage.getItem(LS_CATS);
      const rawU = localStorage.getItem(LS_USERS);
      const rawS = localStorage.getItem(LS_SESSION);
      const rawSet = localStorage.getItem(LS_SETTINGS);
      if (rawI) {
        const parsed = JSON.parse(rawI);
        parsed.forEach(it => { if (!Array.isArray(it.likesBy)) it.likesBy = []; if (!Array.isArray(it.comments)) it.comments = []; });
        setItems(parsed);
      }
      if (rawC) setCategories(JSON.parse(rawC));
      if (rawU) setUsers(JSON.parse(rawU));
      if (rawS) setSession(JSON.parse(rawS));
      if (rawSet) setSettings(JSON.parse(rawSet));
    } catch {}
  }, []);
  // Save
  useEffect(() => { localStorage.setItem(LS_ITEMS, JSON.stringify(items)); }, [items]);
  useEffect(() => { localStorage.setItem(LS_CATS, JSON.stringify(categories)); }, [categories]);
  useEffect(() => { localStorage.setItem(LS_USERS, JSON.stringify(users)); }, [users]);
  useEffect(() => { if (session) localStorage.setItem(LS_SESSION, JSON.stringify(session)); }, [session]);
  useEffect(() => { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); }, [settings]);

  // Theme
  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark'); else root.classList.remove('dark');
    localStorage.setItem(LS_THEME, dark ? 'dark' : 'light');
  }, [dark]);

  // Current user helpers
  const currentUser = session?.user || null;
  const currentProfile = currentUser ? users[currentUser] : null;
  const isAdult = computeAdult(currentProfile, settings);

  // Filtering + sorting
  const filtered = useMemo(() => {
    let list = items.filter((it) => {
      const q = query.trim().toLowerCase();
      const textOk = !q || it.name.toLowerCase().includes(q);
      if (!textOk) return false;
      if (activeCats.length === 0) return true;
      const set = new Set(it.cats || []);
      if (matchAll) return activeCats.every((c) => set.has(c));
      return activeCats.some((c) => set.has(c));
    });
    if (sortBy === "new") list.sort((a, b) => b.createdAt - a.createdAt);
    if (sortBy === "old") list.sort((a, b) => a.createdAt - b.createdAt);
    if (sortBy === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === "custom") list.sort((a, b) => (a.order ?? a.createdAt) - (b.order ?? b.createdAt));
    return list;
  }, [items, query, activeCats, matchAll, sortBy]);

  // Upload/Tag
  function openBulkTag(files) { setPendingFiles(files); setTempTags([]); setOpenTagModal(true); }
  const [openTagModal, setOpenTagModal] = useState(false);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [tempTags, setTempTags] = useState([]);
  const [newCatName, setNewCatName] = useState("");

  function onPickFiles(e) { const files = Array.from(e.target.files || []); if (files.length) openBulkTag(files); e.target.value = ""; }
  function onPickDir(e) { const files = Array.from(e.target.files || []).filter(f => f.type.startsWith('image/')); if (files.length) openBulkTag(files); e.target.value = ""; }

  function readAsDataURL(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }); }
  async function confirmBulkAdd() {
    const now = Date.now();
    let i = 0; const toAdd = [];
    for (const file of pendingFiles) {
      const dataUrl = await readAsDataURL(file);
      toAdd.push({ id: uid(), name: file.webkitRelativePath ? file.webkitRelativePath : file.name.replace(/\.[^.]+$/, ""),
        dataUrl, cats: tempTags, createdAt: now + i, order: now + i, likesBy: [], comments: [] });
      i++;
    }
    setItems(prev => [...prev, ...toAdd]); setOpenTagModal(false); setPendingFiles([]); setTempTags([]);
  }

  // Categories helpers
  function addCategory(name) { const n = name.trim(); if (!n) return; if (!categories.includes(n)) setCategories(c => [...c, n]); setNewCatName(""); }
  function toggleActiveCat(c) { setActiveCats(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]); }
  function toggleTempTag(c) { setTempTags(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]); }

  function removeItem(id) { setItems(prev => prev.filter(it => it.id !== id)); }
  function editItemCats(id, newCats) { setItems(prev => prev.map(it => it.id === id ? { ...it, cats: newCats } : it)); }
  function renameItem(id, newName) { setItems(prev => prev.map(it => it.id === id ? { ...it, name: newName } : it)); }

  // Likes per user
  function toggleLike(id) {
    if (!currentUser) { setLoginOpen(true); return; }
    setItems(prev => prev.map(it => {
      if (it.id !== id) return it;
      const likes = new Set(it.likesBy || []);
      if (likes.has(currentUser)) { likes.delete(currentUser); } else { likes.add(currentUser); }
      return { ...it, likesBy: Array.from(likes) };
    }));
  }
  function isLikedByMe(it) { return currentUser ? (it.likesBy || []).includes(currentUser) : false; }
  function likeCount(it) { return (it.likesBy || []).length; }

  // Comments per user
  function addComment(id, text) {
    if (!currentUser) { setLoginOpen(true); return; }
    const t = (text || '').trim(); if (!t) return;
    const author = users[currentUser]?.name || currentUser;
    const avatarDataUrl = users[currentUser]?.avatarDataUrl || null;
    setItems(prev => prev.map(it => it.id !== id ? it : ({ ...it, comments: [...(it.comments || []), { id: uid(), user: currentUser, author, avatarDataUrl, text: t, createdAt: Date.now() }] })));
  }
  function deleteComment(id, commentId) {
    if (!currentUser) return;
    setItems(prev => prev.map(it => {
      if (it.id !== id) return it;
      const target = (it.comments || []).find(c => c.id === commentId);
      if (!target || target.user !== currentUser) return it;
      return { ...it, comments: (it.comments || []).filter(c => c.id !== commentId) };
    }));
  }

  // Auth: sign up / sign in (username unique). Optional password & avatar
  function handleAuth(form) {
    const username = (form.username.value || '').trim();
    const name = (form.name.value || '').trim();
    const dob = form.dob.value; // YYYY-MM-DD
    const password = (form.password.value || '').trim();
    const avatarFile = form.avatar.files?.[0];

    if (!username || !name || !dob) return;
    const finalize = (avatarDataUrl) => {
      setUsers(prev => {
        const existing = prev[username];
        if (existing) {
          // Login: if existing has password, check
          if (existing.password && existing.password !== password) {
            alert('Senha incorreta para este usuário.');
            return prev;
          }
          // Update profile name/dob/avatar if provided
          const updated = { ...existing, name, dob };
          if (password) updated.password = password;
          if (avatarDataUrl) updated.avatarDataUrl = avatarDataUrl;
          return { ...prev, [username]: updated };
        } else {
          // Create
          const profile = { name, dob };
          if (password) profile.password = password;
          if (avatarDataUrl) profile.avatarDataUrl = avatarDataUrl;
          return { ...prev, [username]: profile };
        }
      });
      setSession({ user: username });
      setLoginOpen(false);
    };

    if (avatarFile) {
      const reader = new FileReader();
      reader.onload = () => finalize(reader.result);
      reader.readAsDataURL(avatarFile);
    } else {
      finalize(null);
    }
  }
  function handleLogout() { setSession(null); localStorage.removeItem(LS_SESSION); }

  // Drag-to-reorder
  const dragIdRef = useRef(null);
  function onDragStart(e, id) { dragIdRef.current = id; e.dataTransfer.effectAllowed = 'move'; }
  function onDragOver(e) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
  function onDropReorder(e, overId) {
    e.preventDefault();
    const fromId = dragIdRef.current; if (!fromId || fromId === overId) return;
    setItems(prev => {
      const map = new Map(prev.map(it => [it.id, it]));
      const from = map.get(fromId); const over = map.get(overId);
      if (!from || !over) return prev;
      const a = from.order ?? from.createdAt; const b = over.order ?? over.createdAt;
      from.order = b; over.order = a; return [...prev];
    });
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-neutral-900">
      <header className="sticky top-0 z-40 bg-white/80 dark:bg-neutral-900/80 backdrop-blur border-b border-gray-200 dark:border-neutral-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap gap-3 items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-black text-white grid place-items-center text-xs font-bold dark:bg-white dark:text-black">IA</div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">Galeria IA Social (Avançado 18+)</h1>
              <p className="text-xs text-gray-500 dark:text-neutral-400 -mt-0.5">Usuários com senha/avatares • likes/comentários • gate 18+ configurável</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={() => fileInputRef.current?.click()} className="px-3 py-2 rounded-xl bg-black text-white text-sm hover:opacity-90 dark:bg-white dark:text-black">+ Imagens</button>
            <input ref={fileInputRef} type="file" accept="image/*" multiple hidden onChange={onPickFiles} />

            <button onClick={() => dirInputRef.current?.click()} className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800" title="Selecionar uma pasta com imagens (Chrome/Edge)">Pasta…</button>
            <input ref={dirInputRef} type="file" multiple hidden onChange={onPickDir} webkitdirectory="true" />

            <button onClick={() => {
              const blob = new Blob([JSON.stringify({ items, categories, users, session, settings }, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob); const a = document.createElement('a');
              a.href = url; a.download = `galeria-ia-${new Date().toISOString().slice(0,10)}.json`; a.click(); URL.revokeObjectURL(url);
            }} className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800">Exportar</button>

            <label className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800 cursor-pointer">
              Importar
              <input type="file" accept="application/json" hidden onChange={(e) => {
                const file = e.target.files?.[0]; if (!file) return;
                const r = new FileReader();
                r.onload = () => { try {
                  const data = JSON.parse(r.result);
                  if (data.items) setItems(data.items);
                  if (data.categories) setCategories(data.categories);
                  if (data.users) setUsers(data.users);
                  if (data.session) setSession(data.session);
                  if (data.settings) setSettings(data.settings);
                } catch { alert('Arquivo inválido'); } };
                r.readAsText(file); e.target.value = '';
              }} />
            </label>

            <button onClick={() => setDark(v => !v)} className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800" title="Alternar tema">{dark ? '🌙' : '☀️'}</button>
            <button onClick={() => setSettingsOpen(true)} className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800">Configurações</button>

            {currentUser ? (
              <div className="flex items-center gap-2 text-sm">
                {users[currentUser]?.avatarDataUrl ? <img src={users[currentUser].avatarDataUrl} className="w-7 h-7 rounded-full object-cover" /> : <div className="w-7 h-7 rounded-full bg-gray-300 dark:bg-neutral-700" />}
                <span className="px-2 py-1 rounded-lg border dark:border-neutral-700">{users[currentUser]?.name || currentUser} {isAdult ? '(18+ liberado)' : '(bloqueado 18+)'}</span>
                <button onClick={handleLogout} className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800">Sair</button>
              </div>
            ) : (
              <button onClick={() => setLoginOpen(true)} className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800">Entrar</button>
            )}
          </div>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-4 py-4">
        <div className="grid md:grid-cols-2 gap-3 mb-4">
          <input value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Buscar por nome..." className="w-full px-4 py-2.5 rounded-xl border focus:outline-none focus:ring-2 focus:ring-black dark:border-neutral-700 dark:bg-neutral-900" />
          <div className="flex gap-2 items-center justify-end">
            <label className="text-sm text-gray-600 dark:text-neutral-300">Ordenar:</label>
            <select value={sortBy} onChange={(e)=>setSortBy(e.target.value)} className="px-3 py-2 rounded-xl border dark:border-neutral-700 dark:bg-neutral-900">
              <option value="custom">Minha ordem</option><option value="new">Mais recentes</option><option value="old">Mais antigas</option><option value="name">Nome (A–Z)</option>
            </select>
            <label className="flex items-center gap-2 text-sm ml-2"><input type="checkbox" checked={matchAll} onChange={(e)=>setMatchAll(e.target.checked)} /> Precisa ter todas as categorias</label>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (<Chip key={c} active={activeCats.includes(c)} onClick={() => toggleActiveCat(c)}>{c}</Chip>))}
          <div className="flex items-center gap-2">
            <input value={newCatName} onChange={(e)=>setNewCatName(e.target.value)} placeholder="Nova categoria" className="px-3 py-1.5 rounded-xl border dark:border-neutral-700 dark:bg-neutral-900" />
            <button onClick={() => addCategory(newCatName)} className="px-3 py-1.5 rounded-xl border hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800 text-sm">Adicionar</button>
          </div>
        </div>

        {!isAdult && categories.includes("+18") && (
          <div className="mt-3 text-xs text-amber-600 dark:text-amber-400">
            Conteúdos marcados como <strong>+18</strong> ficam bloqueados até você entrar e informar sua data. Regra atual: <strong>{settings.ageRule === 'age-years' ? 'idade real ≥ 18' : 'soma dos dígitos ≥ 18'}</strong>.
          </div>
        )}
      </section>

      <section className="max-w-6xl mx-auto px-4 pb-16">
        {filtered.length === 0 ? (
          <div className="text-center text-gray-500 dark:text-neutral-400 py-20">Nenhuma imagem encontrada</div>
        ) : (
          <div className="masonry columns-1 sm:columns-2 lg:columns-3">
            {filtered.map((it) => {
              const is18 = (it.cats || []).includes("+18");
              const blocked = is18 && !isAdult;
              const liked = isLikedByMe(it);
              return (
                <figure key={it.id}
                  className="relative rounded-2xl bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-800 shadow-sm overflow-hidden"
                  draggable onDragStart={(e)=>onDragStart(e,it.id)} onDragOver={onDragOver} onDrop={(e)=>onDropReorder(e,it.id)}
                  title={blocked ? "Conteúdo +18 bloqueado" : "Arraste para reordenar"}>
                  <img src={it.dataUrl} alt={it.name} className={"w-full h-auto " + (blocked ? "blur-md select-none pointer-events-none" : "")} loading="lazy" />
                  {blocked && (
                    <div className="absolute inset-0 bg-black/40 text-white grid place-items-center p-4">
                      <div className="text-center">
                        <div className="text-lg font-semibold mb-1">Conteúdo +18 bloqueado</div>
                        <p className="text-sm mb-3 opacity-90">Faça login e informe sua data. Regra: {settings.ageRule === 'age-years' ? 'idade real ≥ 18' : 'soma dos dígitos ≥ 18'}.</p>
                        <button onClick={() => setLoginOpen(true)} className="px-3 py-2 rounded-xl bg-white text-black">Entrar</button>
                      </div>
                    </div>
                  )}
                  <figcaption className="p-3 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <input className="font-medium w-full px-2 py-1 rounded-lg border dark:border-neutral-700 dark:bg-neutral-900" value={it.name} onChange={(e)=>renameItem(it.id, e.target.value)} />
                      <button onClick={() => removeItem(it.id)} className="ml-2 px-2 py-1 text-sm rounded-lg border hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800" title="Remover">Remover</button>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {(it.cats || []).map((c) => (<span key={c} className="px-2 py-0.5 text-xs rounded-full bg-gray-100 dark:bg-neutral-800 border dark:border-neutral-700">{c}</span>))}
                      </div>
                      <button onClick={() => toggleLike(it.id)} className={"px-2 py-1 rounded-lg text-sm border " + (liked ? "bg-pink-100 border-pink-300 text-pink-700 dark:bg-pink-900/30 dark:border-pink-800 dark:text-pink-300" : "hover:bg-gray-50 dark:border-neutral-700 dark:hover:bg-neutral-800")} title="Curtir">
                        ❤️ {(it.likesBy || []).length}
                      </button>
                    </div>

                    <details className="w-full">
                      <summary className="cursor-pointer select-none text-sm text-gray-700 dark:text-neutral-300">Editar categorias</summary>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {categories.map((c) => {
                          const on = it.cats?.includes(c);
                          return (
                            <Chip key={c} active={on} onClick={() => {
                              const next = on ? (it.cats || []).filter((x)=>x!==c) : [...(it.cats || []), c];
                              editItemCats(it.id, next);
                            }}>{c}</Chip>
                          );
                        })}
                      </div>
                    </details>

                    <div className="border-t dark:border-neutral-800 pt-2">
                      <h4 className="text-sm font-medium mb-2">Comentários ({it.comments?.length || 0})</h4>
                      <CommentList comments={it.comments || []} currentUser={currentUser} onDelete={(cid)=>deleteComment(it.id, cid)} />
                      <CommentForm currentUser={currentUser} onNeedLogin={()=>setLoginOpen(true)} onSubmit={(text)=>addComment(it.id, text)} />
                    </div>
                  </figcaption>
                </figure>
              );})}
          </div>
        )}
      </section>

      {/* Login/SignUp Modal */}
      {loginOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setLoginOpen(false)} />
          <div className="relative bg-white dark:bg-neutral-900 rounded-2xl shadow-xl w-full max-w-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold">Entrar ou criar conta</h3>
              <button onClick={() => setLoginOpen(false)} className="px-2 py-1 rounded-lg text-sm border dark:border-neutral-700">Fechar</button>
            </div>
            <form onSubmit={(e)=>{e.preventDefault(); handleAuth(e.currentTarget);}} className="space-y-3">
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm mb-1">Usuário (único)</label>
                  <input name="username" type="text" required className="w-full px-3 py-2 rounded-xl border dark:border-neutral-700 dark:bg-neutral-900" placeholder="ex.: viperzin" />
                </div>
                <div>
                  <label className="block text-sm mb-1">Nome</label>
                  <input name="name" type="text" required className="w-full px-3 py-2 rounded-xl border dark:border-neutral-700 dark:bg-neutral-900" placeholder="Seu nome" />
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm mb-1">Data de nascimento</label>
                  <input name="dob" type="date" required className="w-full px-3 py-2 rounded-xl border dark:border-neutral-700 dark:bg-neutral-900" />
                  <p className="text-[11px] text-gray-500 mt-1">Regra 18+: {settings.ageRule === 'age-years' ? 'idade real ≥ 18' : 'soma dos dígitos ≥ 18'}.</p>
                </div>
                <div>
                  <label className="block text-sm mb-1">Senha (opcional)</label>
                  <input name="password" type="password" className="w-full px-3 py-2 rounded-xl border dark:border-neutral-700 dark:bg-neutral-900" placeholder="Defina uma senha (opcional)" />
                  <p className="text-[11px] text-gray-500 mt-1">Se definida, será exigida nos próximos logins.</p>
                </div>
              </div>
              <div>
                <label className="block text-sm mb-1">Avatar (opcional)</label>
                <input name="avatar" type="file" accept="image/*" className="block w-full text-sm" />
              </div>
              <div className="flex items-center gap-2">
                <button type="submit" className="px-3 py-2 rounded-xl bg-black text-white dark:bg-white dark:text-black">Continuar</button>
                <button type="button" onClick={() => setLoginOpen(false)} className="px-3 py-2 rounded-xl border dark:border-neutral-700">Cancelar</button>
              </div>
            </form>
            <p className="text-[11px] text-gray-500 mt-3">Dica: se o usuário já existir, o app valida a senha (se houver) e atualiza nome/data/avatar.</p>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSettingsOpen(false)} />
          <div className="relative bg-white dark:bg-neutral-900 rounded-2xl shadow-xl w-full max-w-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold">Configurações</h3>
              <button onClick={() => setSettingsOpen(false)} className="px-2 py-1 rounded-lg text-sm border dark:border-neutral-700">Fechar</button>
            </div>
            <div className="space-y-4">
              <div>
                <div className="text-sm font-medium mb-2">Regra de acesso ao conteúdo +18</div>
                <label className="flex items-center gap-2 text-sm mb-1">
                  <input type="radio" name="ageRule" checked={settings.ageRule === 'digit-sum'} onChange={() => setSettings({ ...settings, ageRule: 'digit-sum' })} />
                  Soma dos dígitos da data ≥ 18
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="ageRule" checked={settings.ageRule === 'age-years'} onChange={() => setSettings({ ...settings, ageRule: 'age-years' })} />
                  Idade real ≥ 18 anos
                </label>
                <p className="text-[11px] text-gray-500 mt-2">A alteração é aplicada imediatamente nesta sessão.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      <footer className="border-t border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
        <div className="max-w-6xl mx-auto px-4 py-6 text-xs text-gray-500 dark:text-neutral-400 flex flex-wrap gap-2 items-center justify-between">
          <span>Galeria IA • Usuários, senha/avatares, likes/comentários e gate 18+ configurável. PWA instalável.</span>
          <span>© {new Date().getFullYear()} José Luiz - Todos os direitos reservados.</span>
        </div>
      </footer>
    </div>
  );
}
