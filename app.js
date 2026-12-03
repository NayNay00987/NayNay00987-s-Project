// ===== 3. JAVASCRIPT : logique et connexion Supabase =====
// ---------- Configuration (à renseigner : Supabase > Project Settings > API) ----------
const SUPABASE_URL = "https://VOTRE-PROJET.supabase.co";
const SUPABASE_ANON_KEY = "VOTRE_CLE_ANON_PUBLIQUE";   // clé "anon" uniquement, JAMAIS la clé service_role

const configured = !SUPABASE_URL.includes("VOTRE-PROJET");
const sb = configured ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

// ---------- Rôles et droits (miroir de schema.sql : le serveur reste l'autorité) ----------
const ROLES = {membre:"Membre",responsable:"Responsable de sous-comité",president:"Président",past_president:"Past Président Immédiat",ancien_president:"Past Président",secretaire:"Secrétaire général",tresorier:"Trésorier",vp_formation:"VP Formation et développement",vp_programmes:"VP Programmes et relations extérieures",conseiller_juridique:"Conseiller juridique",directeur_executif:"Directeur exécutif",directeur_action:"Directeur d’action",conseiller_local:"Conseiller local",admin:"Administrateur"};
const PERMS = {members:["president","vp_formation"],roles:["president"],train:["president","vp_formation"],init:["president","vp_programmes"],task:["president","vp_programmes","responsable"],news:["president","secretaire","vp_programmes"]};
const COUNTRIES = [["+216","Tunisie"],["+213","Algérie"],["+212","Maroc"],["+218","Libye"],["+20","Égypte"],["+33","France"],["+49","Allemagne"],["+39","Italie"],["+1","Canada / États-Unis"],["+44","Royaume-Uni"],["+966","Arabie saoudite"],["+971","Émirats arabes unis"],["+974","Qatar"]];

// ---------- Utilitaires ----------
const ck = r => { if (r.error) throw r.error; return r.data; };
const phoneOk = (cc, n) => (cc === "+216" ? /^[0-9]{8}$/ : /^[0-9]{6,12}$/).test(n);
function shrink(file) {                       // photo -> carré 160 px, JPEG léger
  return new Promise(res => {
    const rd = new FileReader();
    rd.onload = () => { const im = new Image();
      im.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 160; const k = Math.min(im.width, im.height);
        c.getContext("2d").drawImage(im, (im.width-k)/2, (im.height-k)/2, k, k, 0, 0, 160, 160); res(c.toDataURL("image/jpeg", .8)); };
      im.onerror = () => res(null); im.src = rd.result; };
    rd.readAsDataURL(file);
  });
}

// ---------- Application Vue ----------
Vue.createApp({
  data() {
    return {
      configured, ROLES, COUNTRIES, session: null, profile: null, recovering: false, mode: "login", msg: "", err: "", busy: false, view: "home",
      f: {ident: "", pw: ""}, s: {name: "", email: "", pseudo: "", cc: "+216", num: "", cin: "", birth: "", address: "", zip: "", pw: ""},
      newPw: "", forgotEmail: "", pf: {cc: "+216", num: "", address: "", zip: "", rm: false, pw: ""},
      announcements: [], trainings: [], regs: [], initiatives: [], tasks: [], members: [], messages: [],
      chat: null, text: "", q: "", ch: null,
      an: {title: "", body: ""}, tr: {title: "", held_on: "", place: "", trainer: ""}, ini: {title: "", description: ""}, tk: {title: "", committee: ""}
    };
  },
  computed: {
    uid() { return this.session.user.id; },
    firstName() { return this.profile.name.split(" ")[0]; },
    maxBirth() { const d = new Date(); d.setFullYear(d.getFullYear() - 18); return d.toISOString().slice(0, 10); },
    active() { return this.members.filter(m => m.status === "active"); },
    pending() { return this.members.filter(m => m.status === "pending"); },
    others() { return this.active.filter(m => m.id !== this.uid); },
    filteredDir() { const q = this.q.toLowerCase(); return this.active.filter(m => m.name.toLowerCase().includes(q)); },
    donePct() { return this.tasks.length ? Math.round(this.tasks.filter(t => t.status === "done").length / this.tasks.length * 100) : 0; },
    unread() { return this.messages.filter(m => m.recipient === this.uid && !m.read).length; },
    tabs() {
      const t = [{k:"home",l:"Accueil"},{k:"train",l:"Formations"},{k:"init",l:"Initiatives"},{k:"dir",l:"Annuaire"},{k:"msg",l:"Messages"},{k:"profile",l:"Mon profil"}];
      if (this.can("members")) t.push({k:"members",l:"Membres"});
      return t;
    },
    convs() {
      const map = {};
      this.messages.forEach(m => { const o = m.sender === this.uid ? m.recipient : m.sender; const c = map[o] = map[o] || {id: o, last: "", at: "", un: 0};
        c.last = m.body; c.at = m.created_at; if (m.recipient === this.uid && !m.read) c.un++; });
      return Object.values(map).sort((a, b) => b.at.localeCompare(a.at));
    },
    thread() { return this.messages.filter(m => (m.sender === this.uid && m.recipient === this.chat) || (m.recipient === this.uid && m.sender === this.chat)); }
  },
  created() {
    if (!sb) return;
    sb.auth.getSession().then(({data}) => { this.session = data.session; if (data.session) this.boot(); });
    sb.auth.onAuthStateChange((ev, sess) => {
      this.session = sess;
      if (ev === "PASSWORD_RECOVERY") this.recovering = true;
      if (ev === "SIGNED_IN" && sess && !this.profile) setTimeout(() => this.boot(), 0);
      if (ev === "SIGNED_OUT") { this.profile = null; this.stop(); }
    });
  },
  methods: {
    // ----- affichage -----
    can(p) { const r = this.profile.role; return r === "admin" || (PERMS[p] || []).includes(r); },
    canTask(t) { return this.can("task") || this.can("init") || t.owner === this.uid; },
    fmt(d) { return new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("fr-FR", {day: "numeric", month: "long", year: "numeric"}); },
    fmtT(d) { return new Date(d).toLocaleString("fr-FR", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}); },
    dm(b) { return b ? new Date(2000, +b.slice(0, 2) - 1, +b.slice(3)).toLocaleDateString("fr-FR", {day: "numeric", month: "long"}) : "—"; },
    nameOf(id) { const m = this.members.find(x => x.id === id); return m ? m.name : "—"; },
    notify(m) { this.err = ""; this.msg = m; setTimeout(() => { if (this.msg === m) this.msg = ""; }, 4000); },
    fail(e) {
      const t = typeof e === "string" ? e : (e.message || "");
      const map = {"Invalid login credentials": "Identifiant ou mot de passe incorrect.", "Email not confirmed": "Confirmez d’abord votre adresse e-mail (lien reçu par e-mail).", "User already registered": "Cet e-mail est déjà utilisé.", "Database error saving new user": "Création impossible : pseudo, téléphone ou e-mail déjà utilisé, ou données invalides."};
      this.msg = ""; this.err = map[t] || t || "Une erreur est survenue.";
    },
    async run(fn, ok) { this.err = ""; this.busy = true; try { await fn(); if (ok) this.notify(ok); } catch (e) { this.fail(e); } this.busy = false; },
    go(v) { this.view = v; this.msg = ""; this.err = ""; },
    setMode(m) { this.mode = m; this.msg = ""; this.err = ""; },

    // ----- authentification -----
    async login() {
      this.err = ""; this.msg = ""; this.busy = true; let email = this.f.ident.toLowerCase();
      if (!email.includes("@")) { const {data} = await sb.rpc("login_email", {ident: this.f.ident}); email = data || ""; }
      if (!email) { this.busy = false; return this.fail("Identifiant ou mot de passe incorrect."); }
      const {error} = await sb.auth.signInWithPassword({email, password: this.f.pw});
      this.busy = false; if (error) this.fail(error); else this.f.pw = "";
    },
    async signup() {
      const s = this.s; this.err = ""; this.msg = "";
      if (!/^[A-Za-z][A-Za-z0-9._-]{2,19}$/.test(s.pseudo)) return this.fail("Pseudo invalide : 3 à 20 caractères, il commence par une lettre.");
      if (!/^[0-9]{8}$/.test(s.cin)) return this.fail("Le CIN doit contenir exactement 8 chiffres.");
      if (!phoneOk(s.cc, s.num)) return this.fail(s.cc === "+216" ? "Le numéro tunisien doit contenir 8 chiffres." : "Numéro de téléphone invalide.");
      if (!s.birth || s.birth > this.maxBirth) return this.fail("Vous devez avoir au moins 18 ans.");
      this.busy = true;
      const {error} = await sb.auth.signUp({email: s.email.toLowerCase(), password: s.pw, options: {emailRedirectTo: location.href.split("#")[0],
        data: {name: s.name, pseudo: s.pseudo, phone_cc: s.cc, phone_num: s.num, cin: s.cin, birth: s.birth, address: s.address, zip: s.zip}}});
      this.busy = false; if (error) return this.fail(error);
      this.mode = "login"; this.msg = "Un e-mail de confirmation vous a été envoyé. Confirmez votre adresse : le comité exécutif validera ensuite votre compte.";
    },
    forgot() { return this.run(async () => { ck(await sb.auth.resetPasswordForEmail(this.forgotEmail.toLowerCase(), {redirectTo: location.href.split("#")[0]})); this.mode = "login"; this.msg = "Si un compte existe pour cet e-mail, un lien de réinitialisation vient d’être envoyé."; }); },
    setNewPw() { return this.run(async () => { ck(await sb.auth.updateUser({password: this.newPw})); this.newPw = ""; this.recovering = false; this.notify("Mot de passe modifié."); }); },
    async logout() { await sb.auth.signOut(); this.view = "home"; this.members = []; this.messages = []; },

    // ----- chargement des données -----
    async boot() {
      this.err = "";
      const r = await sb.from("profiles").select("*").eq("id", this.session.user.id).single();
      if (r.error) return this.fail(r.error);
      this.profile = r.data;
      this.pf = {cc: r.data.phone_cc, num: r.data.phone_num, address: r.data.address, zip: r.data.zip || "", rm: false, pw: ""};
      if (r.data.status === "active") { await this.loadAll(); this.subscribe(); }
    },
    async loadAll() {
      const q = (t, c, a) => sb.from(t).select("*").order(c, {ascending: a});
      const [an, tr, rg, ini, tk, mb, ms] = await Promise.all([q("announcements", "created_at", false), q("trainings", "held_on", true), sb.from("training_regs").select("*"),
        q("initiatives", "created_at", true), q("tasks", "id", true), q("profiles", "name", true), q("messages", "created_at", true)]);
      this.announcements = an.data || []; this.trainings = tr.data || []; this.regs = rg.data || []; this.initiatives = ini.data || [];
      this.tasks = tk.data || []; this.members = mb.data || []; this.messages = ms.data || [];
    },
    del(table, id) { return this.run(async () => { ck(await sb.from(table).delete().eq("id", id)); await this.loadAll(); }); },

    // ----- annonces, formations, initiatives -----
    addAnn() { return this.run(async () => { ck(await sb.from("announcements").insert({title: this.an.title, body: this.an.body})); this.an = {title: "", body: ""}; await this.loadAll(); }, "Annonce publiée."); },
    addTrain() { return this.run(async () => { ck(await sb.from("trainings").insert({...this.tr})); this.tr = {title: "", held_on: "", place: "", trainer: ""}; await this.loadAll(); }, "Formation ajoutée."); },
    regCount(id) { return this.regs.filter(r => r.training_id === id).length; },
    isReg(id) { return this.regs.some(r => r.training_id === id && r.user_id === this.uid); },
    toggleReg(id) { return this.run(async () => {
      if (this.isReg(id)) ck(await sb.from("training_regs").delete().eq("training_id", id).eq("user_id", this.uid));
      else ck(await sb.from("training_regs").insert({training_id: id, user_id: this.uid}));
      await this.loadAll(); }); },
    addInit() { return this.run(async () => { ck(await sb.from("initiatives").insert({...this.ini})); this.ini = {title: "", description: ""}; await this.loadAll(); }, "Initiative ajoutée."); },
    tasksOf(id) { return this.tasks.filter(t => t.initiative_id === id); },
    pctOf(id) { const l = this.tasksOf(id); return l.length ? Math.round(l.filter(t => t.status === "done").length / l.length * 100) : 0; },
    addTask(id) { return this.run(async () => { ck(await sb.from("tasks").insert({initiative_id: id, ...this.tk})); this.tk = {title: "", committee: ""}; await this.loadAll(); }); },
    setTask(id, st) { return this.run(async () => { ck(await sb.from("tasks").update({status: st}).eq("id", id)); await this.loadAll(); }); },

    // ----- profil et gestion des membres -----
    async saveProfile() {
      if (!phoneOk(this.pf.cc, this.pf.num)) return this.fail("Numéro de téléphone invalide.");
      const file = this.$refs.photo && this.$refs.photo.files[0];
      let photo = this.pf.rm ? "" : null; if (file) photo = await shrink(file);
      await this.run(async () => {
        ck(await sb.rpc("update_my_profile", {p_cc: this.pf.cc, p_num: this.pf.num, p_address: this.pf.address, p_zip: this.pf.zip, p_photo: photo}));
        if (this.pf.pw) ck(await sb.auth.updateUser({password: this.pf.pw}));
        await this.boot();
      }, "Vos modifications sont enregistrées.");
    },
    setStatus(id, st) { return this.run(async () => { ck(await sb.rpc("set_status", {target: id, st})); await this.loadAll(); }, st === "active" ? "Compte validé." : "Demande refusée."); },
    setRole(id, role) { return this.run(async () => { ck(await sb.rpc("set_role", {target: id, new_role: role})); await this.loadAll(); }, "Rôle modifié."); },

    // ----- messagerie instantanée -----
    openChat(id) { if (!id) return; this.chat = id; this.view = "msg"; this.markRead(); this.scroll(); },
    scroll() { this.$nextTick(() => { const t = this.$refs.thr; if (t) t.scrollTop = t.scrollHeight; }); },
    async markRead() {
      const un = this.messages.filter(m => m.recipient === this.uid && m.sender === this.chat && !m.read);
      if (!un.length) return;
      un.forEach(m => m.read = true);
      await sb.from("messages").update({read: true}).eq("recipient", this.uid).eq("sender", this.chat).eq("read", false);
    },
    sendMsg() { return this.run(async () => {
      const m = ck(await sb.from("messages").insert({recipient: this.chat, body: this.text.trim()}).select().single());
      this.messages.push(m); this.text = ""; this.scroll(); }); },
    subscribe() {
      if (this.ch) return;
      this.ch = sb.channel("messages-live").on("postgres_changes", {event: "INSERT", schema: "public", table: "messages"}, p => {
        if (p.new.sender === this.uid || this.messages.some(m => m.id === p.new.id)) return;
        this.messages.push(p.new); if (this.chat === p.new.sender) { this.markRead(); this.scroll(); }
      }).subscribe();
    },
    stop() { if (this.ch) { sb.removeChannel(this.ch); this.ch = null; } }
  }
}).mount("#app");

// ---------- Application installable (PWA) ----------
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js"));
}
