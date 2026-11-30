import { auth, db } from "./firebase-config.js";
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, addDoc, deleteDoc, doc, updateDoc, onSnapshot, increment,
  serverTimestamp, FieldPath, query, orderBy, where, runTransaction, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ---------- Catalog: edit sections, categories and sizes here ---------- */
const AGES = ["0-3 yrs", "3-5 yrs", "5-7 yrs", "7-9 yrs"];
const LETTERS = ["XS", "S", "M", "L", "XL", "XXL"];
const rng = (a, b, s = 1) => Array.from({ length: Math.floor((b - a) / s) + 1 }, (_, i) => String(a + i * s));

const CATALOG = {
  men:   { label: "Men",   clothes: ["Shirts", "T-shirts", "Jeans", "Jackets", "Sweaters", "Socks"],  shoes: ["Sneakers", "Formal", "Sandals"] },
  women: { label: "Women", clothes: ["Dresses", "Blouses", "Jeans", "Jackets", "Sweaters", "Socks"],  shoes: ["Sneakers", "Heels", "Flats", "Sandals"] },
  boys:  { label: "Boys",  clothes: ["Shirts", "T-shirts", "Jeans", "Jackets", "Sweaters", "Socks"],  shoes: ["Sneakers", "Sandals", "School shoes"] },
  girls: { label: "Girls", clothes: ["Dresses", "Blouses", "Jeans", "Jackets", "Sweaters", "Socks"],  shoes: ["Sneakers", "Sandals", "School shoes"] }
};

const sizesFor = (section, kind, cat) => {
  if (section === "boys" || section === "girls") return AGES;
  if (kind === "shoes") return section === "men" ? rng(39, 46) : rng(35, 42);
  if (cat === "Jeans") return section === "men" ? rng(28, 40, 2) : rng(6, 16, 2);
  return LETTERS;
};

/* ---------- Helpers ---------- */
const $ = s => document.querySelector(s);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ksh = n => "KSh " + Number(n).toLocaleString("en-KE");
const total = i => Object.values(i.stock || {}).reduce((a, b) => a + b, 0);
const st = { section: "men", kind: "clothes", cat: null, q: "", items: [], loading: true, sales: null, view: "stock" };

let toastTimer;
const toast = (m, ms = 4000) => {
  const t = $("#toast");
  t.textContent = m; t.hidden = false;
  t.classList.toggle("wait", !ms);
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => (t.hidden = true), ms);
};
const busy = (b, on, label = "") => {
  if (on) { b.dataset.t = b.dataset.t || b.textContent; b.disabled = true; b.innerHTML = `<span class="spin"></span>${label}...`; }
  else { b.disabled = false; if (b.dataset.t) b.textContent = b.dataset.t; delete b.dataset.t; }
};
const msg = e => ({
  "auth/invalid-credential": "Wrong email or password.",
  "auth/email-already-in-use": "That email already has an account. Sign in instead.",
  "auth/weak-password": "Use a password with at least 6 characters.",
  "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
  "permission-denied": "This account is not allowed to access the stock list. Ask the owner to add your email to the rules."
}[e.code] || e.message);

/* ---------- Login ---------- */
let mode = "in";
$("#authForm").onsubmit = async e => {
  e.preventDefault();
  $("#authErr").textContent = "";
  busy($("#authGo"), true, mode === "in" ? "Signing in" : "Creating account");
  try {
    const args = [auth, $("#email").value.trim(), $("#pw").value];
    mode === "in" ? await signInWithEmailAndPassword(...args) : await createUserWithEmailAndPassword(...args);
  } catch (err) { $("#authErr").textContent = msg(err); busy($("#authGo"), false); }
};
$("#swap").onclick = () => {
  mode = mode === "in" ? "up" : "in";
  $("#authGo").textContent = mode === "in" ? "Sign in" : "Create account";
  $("#swap").textContent = mode === "in" ? "Create an account instead" : "Sign in instead";
  $("#authLead").textContent = mode === "in" ? "Sign in to manage the shop's stock." : "Create your staff account.";
  $("#authErr").textContent = "";
};
$("#out").onclick = () => signOut(auth);

let unsubs = [];
onAuthStateChanged(auth, user => {
  $("#boot").hidden = true;
  $("#auth").hidden = !!user;
  $("#app").hidden = !user;
  unsubs.forEach(u => u()); unsubs = [];
  if (!user) { busy($("#authGo"), false); return; }
  $("#who").textContent = user.email;
  st.loading = true; st.sales = null; render();
  const since = new Date(); since.setDate(since.getDate() - 6); since.setHours(0, 0, 0, 0);
  unsubs.push(
    onSnapshot(
      query(collection(db, "items"), orderBy("name")),
      snap => { st.loading = false; st.items = snap.docs.map(d => ({ id: d.id, ...d.data() })); render(); },
      err => { st.loading = false; render(); toast(msg(err)); }
    ),
    onSnapshot(
      query(collection(db, "sales"), where("createdAt", ">=", Timestamp.fromDate(since)), orderBy("createdAt", "desc")),
      snap => {
        st.sales = snap.docs.map(d => { const x = d.data({ serverTimestamps: "estimate" }); return { id: d.id, ...x, at: (x.createdAt || Timestamp.now()).toDate() }; });
        render();
      },
      err => { st.sales = []; render(); toast(msg(err)); }
    )
  );
});

/* ---------- Rendering ---------- */
function renderNav() {
  $("#tabs").innerHTML = [["stock", "Stock"], ["low", `Low stock (${lowItems().length})`], ["sales", "Sales"]]
    .map(([v, l]) => `<button data-view="${v}" aria-pressed="${st.view === v}">${l}</button>`).join("");
  $("#sections").innerHTML = [["Adults", ["men", "women"]], ["Children", ["boys", "girls"]]]
    .map(([g, ks]) => `<div class="grp"><span>${g}</span>${ks.map(k =>
      `<button data-sec="${k}" aria-pressed="${st.section === k}">${CATALOG[k].label}</button>`).join("")}</div>`).join("");
  $("#kinds").innerHTML = [["clothes", "Clothes"], ["shoes", "Shoes"]]
    .map(([k, l]) => `<button data-kind="${k}" aria-pressed="${st.kind === k}">${l}</button>`).join("");
  const grp = st.items.filter(i => i.section === st.section && i.kind === st.kind);
  const n = c => grp.filter(i => c === "All" || i.category === c).reduce((a, i) => a + total(i), 0);
  $("#cats").innerHTML = ["All", ...CATALOG[st.section][st.kind]]
    .map(c => `<button data-cat="${c}" aria-pressed="${(st.cat || "All") === c}">${c} (${n(c)})</button>`).join("");
}

const hay = i => `${i.name} ${i.category} ${CATALOG[i.section].label} ${i.kind}`.toLowerCase();
const words = () => st.q.toLowerCase().split(/\s+/).filter(Boolean);
const LOW = 2;
const lowSizes = i => sizesFor(i.section, i.kind, i.category).filter(s => s in (i.stock || {}) && i.stock[s] <= LOW);
const lowItems = () => st.items.filter(i => lowSizes(i).length);
const visible = () => words().length
  ? st.items.filter(i => words().every(w => hay(i).includes(w)))
  : st.items.filter(i => i.section === st.section && i.kind === st.kind && (!st.cat || i.category === st.cat));

const row = (i, onlyLow) => {
  const cells = (onlyLow ? lowSizes(i) : sizesFor(i.section, i.kind, i.category)).map(s => {
    const q = (i.stock || {})[s] || 0;
    const b = d => `<button data-id="${i.id}" data-size="${s}" data-d="${d}" aria-label="${d > 0 ? "Add" : "Remove"} one, size ${s}">${d > 0 ? "+" : "\u2212"}</button>`;
    return `<div class="sz ${q === 0 ? "out" : q <= 2 ? "low" : ""}"><b>${s}</b><div>${b(-1)}<output>${q}</output>${b(1)}</div></div>`;
  }).join("");
  return `<article class="row"><div class="head"><div><h3>${esc(i.name)}</h3>
    <p>${esc(i.category)}, ${ksh(i.price)}, ${total(i)} in stock</p>
    ${st.view === "low" || (st.view === "stock" && words().length) ? `<button class="go" data-go="${i.id}">Open ${CATALOG[i.section].label}, ${i.kind === "shoes" ? "Shoes" : "Clothes"}, ${esc(i.category)}</button>` : ""}</div>
    <div class="acts"><button class="go" data-sell="${i.id}">Record sale</button><button class="link" data-del="${i.id}">Delete</button></div></div><div class="sizes">${cells}</div></article>`;
};

function render() {
  const wrap = document.querySelector(".wrap");
  wrap.dataset.view = st.view;
  renderNav();
  const low = st.view === "low";
  const v = low ? lowItems() : visible();
  const pcs = v.reduce((a, i) => a + total(i), 0);
  const val = v.reduce((a, i) => a + total(i) * i.price, 0);
  const searching = st.view === "stock" && words().length > 0;
  wrap.classList.toggle("searching", searching);
  $("#summary").textContent = st.loading ? "Loading stock..." : low
    ? `${v.length} items have sizes with ${LOW} or fewer left`
    : searching ? `${v.length} results across all sections, ${pcs} pieces in stock`
    : `${v.length} items, ${pcs} pieces in stock, worth ${ksh(val)}`;
  let html;
  if (st.loading) html = '<div class="skel"></div>'.repeat(3);
  else if (low) html = v.length ? Object.keys(CATALOG).map(sec => {
      const its = v.filter(i => i.section === sec);
      return its.length ? `<h2 class="gh">${CATALOG[sec].label}</h2>` + its.map(i => row(i, true)).join("") : "";
    }).join("") : `<p class="empty">Nothing is running low. Sizes with ${LOW} or fewer left will appear here.</p>`;
  else html = v.length ? v.map(i => row(i)).join("")
    : `<p class="empty">${searching ? "No items match that search. Try fewer words." : "Nothing here yet. Use Add item to stock this section."}</p>`;
  $("#list").innerHTML = html;
  renderTotals();
  renderSales();
}

function renderTotals() {
  const sum = a => a.reduce((x, i) => x + total(i), 0);
  $("#totals summary").textContent = `Stock totals by group (${sum(st.items)} pieces in the shop)`;
  $("#totalsBody").innerHTML = Object.entries(CATALOG).map(([sec, c]) => {
    const mine = st.items.filter(i => i.section === sec);
    const block = (k, label) => `<dt>${label}</dt>` + c[k].map(cat =>
      `<div class="t"><span>${cat}</span><b>${sum(mine.filter(i => i.kind === k && i.category === cat))}</b></div>`).join("");
    return `<div><h4>${c.label}, ${sum(mine)} pieces</h4><dl>${block("clothes", "Clothes")}${block("shoes", "Shoes")}</dl></div>`;
  }).join("");
}

/* ---------- Interactions ---------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.sec) { st.section = d.sec; st.cat = null; render(); }
  else if (d.kind) { st.kind = d.kind; st.cat = null; render(); }
  else if (d.cat) { st.cat = d.cat === "All" ? null : d.cat; render(); }
  else if (d.go) {
    const it = st.items.find(i => i.id === d.go);
    st.section = it.section; st.kind = it.kind; st.cat = it.category; st.q = "";
    $("#q").value = ""; render(); window.scrollTo({ top: 0 });
  }
  else if (d.view) { st.view = d.view; render(); window.scrollTo({ top: 0 }); }
  else if (d.sell) openSell(d.sell);
  else if (d.d) {
    const it = st.items.find(i => i.id === d.id);
    if (+d.d < 0 && !((it.stock || {})[d.size] > 0)) return;
    try { await updateDoc(doc(db, "items", d.id), new FieldPath("stock", d.size), increment(+d.d)); }
    catch (err) { toast(msg(err)); }
  } else if (d.del) {
    const it = st.items.find(i => i.id === d.del);
    if (confirm(`Delete "${it.name}" and all its stock counts?`)) {
      try { await deleteDoc(doc(db, "items", d.del)); } catch (err) { toast(msg(err)); }
    }
  }
});
$("#q").oninput = e => { st.q = e.target.value; render(); };

/* ---------- Add item ---------- */
const f = $("#addForm"), E = f.elements;
const opts = a => a.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");

function drawSizes() {
  $("#sizeInputs").innerHTML = sizesFor(E.section.value, E.kind.value, E.category.value)
    .map(s => `<label>${s}<input type="number" min="0" value="0" data-size="${s}"></label>`).join("");
}
function syncCats(keep) {
  E.category.innerHTML = opts(CATALOG[E.section.value][E.kind.value].map(c => [c, c]));
  if (keep) E.category.value = keep;
  drawSizes();
}
$("#addBtn").onclick = () => {
  E.section.innerHTML = opts(Object.entries(CATALOG).map(([k, v]) => [k, v.label]));
  E.kind.innerHTML = opts([["clothes", "Clothes"], ["shoes", "Shoes"]]);
  E.section.value = st.section; E.kind.value = st.kind;
  syncCats(st.cat);
  $("#addErr").textContent = "";
  $("#dlg").showModal();
};
E.section.onchange = E.kind.onchange = () => syncCats();
E.category.onchange = drawSizes;
$("#cancel").onclick = () => $("#dlg").close();

f.onsubmit = async e => {
  e.preventDefault();
  const stock = {};
  $("#addErr").textContent = "";
  document.querySelectorAll("#sizeInputs input").forEach(i => { const n = Math.max(0, parseInt(i.value) || 0); if (n > 0) stock[i.dataset.size] = n; });
  if (!Object.keys(stock).length) { $("#addErr").textContent = "Enter a quantity for at least one size."; return; }
  const data = {
    name: E.name.value.trim(), price: Number(E.price.value),
    section: E.section.value, kind: E.kind.value, category: E.category.value,
    stock, createdAt: serverTimestamp(), createdBy: auth.currentUser.email
  };
  // Close first and jump to the new item's group, so a slow connection never leaves the popup stuck open.
  st.section = data.section; st.kind = data.kind; st.cat = null; st.q = ""; $("#q").value = "";
  f.reset(); $("#dlg").close(); render();
  toast("Saving item...", 0);
  try { await addDoc(collection(db, "items"), data); toast("Item saved"); }
  catch (err) { toast(msg(err), 8000); }
};

/* ---------- Sales ---------- */
function renderSales() {
  if (st.view !== "sales") return;
  if (!st.sales) { $("#sales").innerHTML = '<div class="skel"></div>'.repeat(3); return; }
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const figs = a => [a.reduce((x, s) => x + s.total, 0), a.reduce((x, s) => x + s.qty, 0)];
  const [dt, dq] = figs(st.sales.filter(s => s.at >= day0)), [wt, wq] = figs(st.sales);
  const when = d => d.toLocaleString("en-KE", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  $("#sales").innerHTML =
    `<div class="figs"><div><b>${ksh(dt)}</b><span>Today, ${dq} pieces</span></div><div><b>${ksh(wt)}</b><span>Last 7 days, ${wq} pieces</span></div></div>` +
    (st.sales.length ? st.sales.map(s => `<article class="row"><div class="head"><div><h3>${esc(s.name)}</h3>
      <p>${esc((CATALOG[s.section] || {}).label || s.section)}, ${esc(s.category)}, size ${esc(s.size)}, ${s.qty} x ${ksh(s.unitPrice)}</p>
      <p>${when(s.at)}, ${esc(s.soldBy)}</p></div><b>${ksh(s.total)}</b></div></article>`).join("")
      : `<p class="empty">No sales in the last 7 days. Open an item in Stock and choose Record sale.</p>`);
}

const sf = $("#sellForm"), S = sf.elements;
let selling = null;
const sellTotal = () => { $("#sellTotal").textContent = "Total: " + ksh((+S.qty.value || 0) * (+S.price.value || 0)); };

function openSell(id) {
  const it = st.items.find(i => i.id === id);
  const sizes = sizesFor(it.section, it.kind, it.category).filter(s => (it.stock || {})[s] > 0);
  if (!sizes.length) { toast("Nothing in stock to sell. Add stock with the + buttons first."); return; }
  selling = it;
  $("#sellName").textContent = `${it.name}, ${CATALOG[it.section].label}, ${it.category}`;
  S.size.innerHTML = opts(sizes.map(s => [s, `${s} (${it.stock[s]} in stock)`]));
  S.qty.value = 1; S.qty.max = it.stock[sizes[0]]; S.price.value = it.price;
  $("#sellErr").textContent = ""; sellTotal();
  $("#sellDlg").showModal();
}
S.size.onchange = () => { S.qty.max = selling.stock[S.size.value]; };
S.qty.oninput = S.price.oninput = sellTotal;
$("#sellCancel").onclick = () => $("#sellDlg").close();

sf.onsubmit = async e => {
  e.preventDefault();
  const size = S.size.value, qty = parseInt(S.qty.value), unitPrice = Number(S.price.value);
  const btn = sf.querySelector(".primary"), it = selling;
  $("#sellErr").textContent = "";
  busy(btn, true, "Recording sale");
  try {
    // A transaction re-checks stock on the server, so two people can't sell the same last piece.
    await runTransaction(db, async tx => {
      const ref = doc(db, "items", it.id), snap = await tx.get(ref);
      const have = snap.exists() ? ((snap.data().stock || {})[size] || 0) : 0;
      if (have < qty) throw new Error(`Only ${have} left in size ${size}.`);
      tx.update(ref, new FieldPath("stock", size), increment(-qty));
      tx.set(doc(collection(db, "sales")), {
        itemId: it.id, name: it.name, section: it.section, kind: it.kind, category: it.category,
        size, qty, unitPrice, total: qty * unitPrice, soldBy: auth.currentUser.email, createdAt: serverTimestamp()
      });
    });
    $("#sellDlg").close(); toast("Sale recorded");
  } catch (err) { $("#sellErr").textContent = msg(err); }
  busy(btn, false);
};