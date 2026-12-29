const scale = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
let currentSongData = null;
let currentLibNodeId = null; // מזהה השיר שמוצג, אם נפתח מהספרייה (ולא מחיפוש)
let activeFolderForColor = null;
const HOME_TEXT = "חפש שיר, או בחר שיר מהספרייה";
let homeShown = true; // מסך הפתיחה (בלי שיר, בלי חיפוש) מוצג עכשיו
let viewSeq = 0;      // עולה בכל מעבר מסך, כדי שתשובת חיפוש שאיחרה לא תחליף את מה שנפתח בינתיים

// 30 צבעים לתיקיות, מסודרים לפי גוון (כוללים את 10 הצבעים המקוריים, שתיקיות קיימות משתמשות בהם)
const DEFAULT_FOLDER_COLOR = "#1f6b3a";
const PRESET_COLORS = [
    // ירוקים
    "#1f6b3a", "#2e8b57", "#5c8a3a", "#6b8e23", "#8fbf6a", "#a8d5ba",
    // כחולים וטורקיז
    "#3f8f7a", "#4fb3b0", "#3d6a8a", "#2f5d8a", "#5aa9d6", "#9cc9e8",
    // סגולים
    "#5e3c8c", "#7a5a8c", "#9b7fd1", "#c3aee3", "#b35c8a", "#e57f8f",
    // אדומים וורודים, כתומים
    "#8e2c3a", "#d9534f", "#f2a7b8", "#c8742c", "#e8955a", "#f2c14e",
    // צהובים, חומים ואפורים
    "#c49a2c", "#e9d97a", "#8b4a2b", "#b8a48a", "#7a7466", "#4a4a4a"
];

const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");
const songDisplay = document.getElementById("songDisplay");
const sourceInfo = document.getElementById("sourceInfo");
const saveBtn = document.getElementById("saveBtn");
const libraryContainer = document.getElementById("libraryContainer");
const addFolderBtnRoot = document.getElementById("addFolderBtnRoot");
const rootDropZone = document.getElementById("rootDropZone");
const contextMenu = document.getElementById("contextMenu");
const contextMenuList = document.getElementById("contextMenuList");
const sidebarArea = document.getElementById("sidebarArea");
const colorModal = document.getElementById("colorModal");
const paletteGrid = document.getElementById("paletteGrid");
const closePaletteBtn = document.getElementById("closePaletteBtn");

// המרת צבע HEX ל-RGBA עבור רקע שקוף ועדין
function hexToRgba(hex, alpha = 0.15) {
    let cleanHex = hex.replace("#", "");
    if (cleanHex.length === 3) {
        cleanHex = cleanHex.split("").map(c => c + c).join("");
    }
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ===== ספריות: עברית ואנגלית =====
// המפתח הבסיסי משתנה לפי המשתמש המחובר (firebase-sync.js מעדכן אותו)
const GUEST_LIB_KEY = "chordLibraryData";
window.libraryStorageKey = GUEST_LIB_KEY;

function emptyLibrary(lang) {
    return { id: "root", type: "folder", name: lang === "en" ? "My Library" : "הספרייה שלי", color: DEFAULT_FOLDER_COLOR, isExpanded: true, children: [] };
}

function parseLibrary(raw, lang) {
    let data = null;
    try { data = JSON.parse(raw); } catch (e) {}
    if (Array.isArray(data)) { // פורמט ישן מאוד: מערך של שירים
        const lib = emptyLibrary(lang);
        lib.children = data.map(s => ({...s, id: "song_" + Math.random(), type: 'file'}));
        return lib;
    }
    if (!data || !Array.isArray(data.children)) return emptyLibrary(lang);
    return data;
}

function storageKeyFor(base, lang) { return base + (lang === "en" ? "_en" : ""); }

function readLibraryFromStorage(lang, base) {
    let raw = null;
    try { raw = localStorage.getItem(storageKeyFor(base || window.libraryStorageKey, lang)); } catch (e) {}
    return parseLibrary(raw, lang);
}

const libs = { he: readLibraryFromStorage("he"), en: readLibraryFromStorage("en") };
let activeLang = "he";
try { if (localStorage.getItem("activeLibLang") === "en") activeLang = "en"; } catch (e) {}
let myLibrary = libs[activeLang]; // הספרייה הפעילה כרגע (כל הפונקציות למטה עובדות עליה)

window.myLibrary = myLibrary;
window.libraries = libs;
window.renderLibrary = renderLibrary;

function replaceInPlace(target, source) {
    Object.keys(target).forEach(k => delete target[k]);
    Object.assign(target, source);
}

// מצב אופליין: כשלא מחוברים ויש עותק אופליין פעיל, שינויים נשארים רק בזיכרון ולא נשמרים
function isReadOnlyOffline() {
    try { return window.libraryStorageKey === GUEST_LIB_KEY && !!localStorage.getItem("offlineActiveId"); } catch (e) { return false; }
}

let lastStorageFullToast = 0;
function persistLocal() {
    if (isReadOnlyOffline()) return false;
    try {
        localStorage.setItem(storageKeyFor(window.libraryStorageKey, "he"), JSON.stringify(libs.he));
        localStorage.setItem(storageKeyFor(window.libraryStorageKey, "en"), JSON.stringify(libs.en));
        return true;
    } catch (e) {
        // הזיכרון של הדפדפן/האפליקציה מלא: לא שותקים, מודיעים
        if (Date.now() - lastStorageFullToast > 15000) {
            lastStorageFullToast = Date.now();
            showToast("⚠️ אין מספיק מקום במכשיר. מחק עותקי אופליין ישנים");
        }
        return false;
    }
}

// --- פונקציות שקוד הענן (firebase-sync.js) משתמש בהן ---
window.getLibrariesForCloud = function () {
    return JSON.parse(JSON.stringify({ he: libs.he, en: libs.en }));
};

window.readGuestLibraries = function () {
    if (localStorage.getItem("offlineActiveId")) return { he: null, en: null };
    return { he: readLibraryFromStorage("he", GUEST_LIB_KEY), en: readLibraryFromStorage("en", GUEST_LIB_KEY) };
};

// נקרא כשהענן שלח נתונים. מחליף את הספריות בזיכרון (בלי לכתוב חזרה לענן).
// he / en יכולים להיות null אם הענן לא שלח אותם - אז הספרייה המקומית נשארת כמו שהיא.
window.applyLibrariesFromCloud = function (he, en) {
    if (he) replaceInPlace(libs.he, he);
    if (en) replaceInPlace(libs.en, en);
    persistLocal(); // נשמר תחת מפתח המשתמש בלבד. עותק האופליין (ספריית האורח) מתעדכן רק בכפתור ההורדה
    renderLibrary();
    updateOfflineBanner();
};

// הספריות השמורות במכשיר תחת המפתח הנוכחי (של המשתמש המחובר)
window.readUserLibraries = function () {
    return { he: readLibraryFromStorage("he"), en: readLibraryFromStorage("en") };
};

window.emptyLibraries = function () { return { he: emptyLibrary("he"), en: emptyLibrary("en") }; };

// נקרא מיד כשמשתמש מתחבר, לפני שהענן עונה: מציג את מה שנשמר במכשיר למשתמש הזה.
// (בלי זה הוצגה ספריית האורח / עותק האופליין, ושינויים שנשמרו בטלפון "חזרו למקור" עד שהענן ענה)
// אם אין במכשיר כלום למשתמש: עותק האופליין רק אם הוא של אותו חשבון, אחרת ספרייה ריקה עד שהענן יענה
window.loadUserLibrariesForStart = function (email) {
    let he = readLibraryFromStorage("he"), en = readLibraryFromStorage("en");
    if (he.children.length === 0 && en.children.length === 0) {
        const c = activeCopy();
        if (c && c.email && c.email === email) {
            he = parseLibrary(JSON.stringify(c.he), "he");
            en = parseLibrary(JSON.stringify(c.en), "en");
        }
    }
    replaceInPlace(libs.he, he);
    replaceInPlace(libs.en, en);
    renderLibrary();
    updateOfflineBanner();
    updateSaveChangesBtn();
};

// מיזוג אחרי שהמכשיר היה מנותק מהענן ונשמרו בו שינויים.
// base = הספרייה כפי שהייתה בענן בפעם האחרונה שהמכשיר היה מסונכרן (יכול להיות null).
// - שיר/תיקייה חדשים במכשיר: מתווספים.
// - שינוי שם / תוכן / צבע: אם השתנה במכשיר לעומת base - של המכשיר, אחרת של הענן.
// - נמחק במכשיר (היה ב-base, לא במכשיר): נמחק. נמחק במכשיר אחר (היה ב-base, לא בענן): לא חוזר.
// - בלי base: רק מוסיפים את מה שחדש במכשיר, ובהתנגשות הענן קובע.
window.mergeLibraries = function (cloud, local, base) {
    const out = JSON.parse(JSON.stringify(cloud));
    const LANGS = ["he", "en"];
    const index = (libsObj) => {
        const m = new Map();
        const walk = (n) => { if (n.id !== "root") m.set(n.id, n); (n.children || []).forEach(walk); };
        LANGS.forEach(l => { if (libsObj && libsObj[l]) walk(libsObj[l]); });
        return m;
    };
    const baseIdx = index(base), localIdx = index(local), outIdx = index(out);
    const FIELDS = ["title", "name", "content", "color", "source", "transpose", "fav"];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    // נמחק במכשיר הזה: היה בבסיס, לא קיים במכשיר
    if (base) {
        const prune = (n) => {
            if (!n.children) return;
            n.children = n.children.filter(c => !(baseIdx.has(c.id) && !localIdx.has(c.id)));
            n.children.forEach(prune);
        };
        LANGS.forEach(l => { if (out[l]) prune(out[l]); });
    }

    LANGS.forEach(l => {
        const visit = (localNode, outParent) => {
            (localNode.children || []).forEach(child => {
                let target = outIdx.get(child.id);
                if (target) {
                    const b = baseIdx.get(child.id);
                    if (b) FIELDS.forEach(f => { if (!same(child[f], b[f])) target[f] = JSON.parse(JSON.stringify(child[f] === undefined ? null : child[f])); });
                } else if (base && baseIdx.has(child.id)) {
                    return; // נמחק בענן (ממכשיר אחר) - לא מחזירים
                } else {
                    target = JSON.parse(JSON.stringify(child));
                    if (target.type === "folder") target.children = [];
                    outParent.children.push(target);
                    outIdx.set(child.id, target);
                }
                if (child.type === "folder" && target.type === "folder") visit(child, target);
            });
        };
        if (!local || !local[l]) return;
        if (!out[l]) { out[l] = JSON.parse(JSON.stringify(local[l])); return; }
        visit(local[l], out[l]);
    });

    // העברה לתיקייה אחרת וסדר חדש שנעשו במכשיר הזה (לעומת base) נשמרים
    if (base) {
        const K = (l, n) => n.id === "root" ? l + ":root" : n.id;
        const parents = (libsObj) => {
            const m = new Map();
            LANGS.forEach(l => {
                const walk = (n) => (n.children || []).forEach(c => { m.set(c.id, K(l, n)); walk(c); });
                if (libsObj && libsObj[l]) walk(libsObj[l]);
            });
            return m;
        };
        const folders = (libsObj) => {
            const m = new Map();
            LANGS.forEach(l => {
                const walk = (n) => { m.set(K(l, n), n); (n.children || []).forEach(walk); };
                if (libsObj && libsObj[l]) walk(libsObj[l]);
            });
            return m;
        };
        const baseParent = parents(base), localParent = parents(local);
        const outFolders = folders(out), baseFolders = folders(base), localFolders = folders(local);
        const holds = (node, id) => node.id === id || (node.children || []).some(c => holds(c, id));
        const outParentOf = (id) => { for (const f of outFolders.values()) if ((f.children || []).some(c => c.id === id)) return f; return null; };
        localParent.forEach((pid, id) => {
            if (!baseParent.has(id) || baseParent.get(id) === pid) return;
            const node = outIdx.get(id), dest = outFolders.get(pid), from = outParentOf(id);
            if (!node || !dest || !from || from === dest || holds(node, dest.id)) return;
            from.children = from.children.filter(c => c.id !== id);
            dest.children.push(node);
        });
        localFolders.forEach((lf, fid) => {
            const of = outFolders.get(fid), bf = baseFolders.get(fid);
            if (!of || !bf || lf.type !== "folder") return;
            const inOut = new Set(of.children.map(c => c.id));
            const localOrder = lf.children.map(c => c.id).filter(id => inOut.has(id));
            const inLocal = new Set(localOrder);
            const baseOrder = bf.children.map(c => c.id).filter(id => inLocal.has(id));
            if (same(localOrder, baseOrder)) return;
            const byId = new Map(of.children.map(c => [c.id, c]));
            const slots = [];
            of.children.forEach((c, i) => { if (inLocal.has(c.id)) slots.push(i); });
            const next = of.children.slice();
            slots.forEach((slot, i) => { next[slot] = byId.get(localOrder[i]); });
            of.children = next;
        });
    }
    return out;
};

// נקרא בהתנתקות: טוען מחדש את ספריות האורח המקומיות
window.reloadLibraryFromLocal = function () {
    replaceInPlace(libs.he, readLibraryFromStorage("he"));
    replaceInPlace(libs.en, readLibraryFromStorage("en"));
    renderLibrary();
    updateOfflineBanner();
};

let lastReadOnlyToast = 0;
function saveLibrary() {
    persistLocal();
    renderLibrary();
    if (isReadOnlyOffline() && Date.now() - lastReadOnlyToast > 15000) {
        lastReadOnlyToast = Date.now();
        showToast("📴 מצב אופליין: השינויים לא יישמרו");
    }
    // מסמנים שיש שינוי שעוד לא אושר בענן (כדי לא לאבד אותו אם הענן לא זמין כרגע)
    if (!isReadOnlyOffline() && window.markPendingSync) window.markPendingSync();
    // נשמר בענן רק אם מחוברים והענן אומת (ההגנות בתוך firebase-sync.js)
    if (window.saveLibraryToCloud) window.saveLibraryToCloud();
}

// פתיחה/סגירה של תיקייה: נשמר רק במכשיר, בלי לשלוח את כל הספרייה לענן
function saveLocalOnly() {
    persistLocal();
    renderLibrary();
}

// אתחול הצבעים במודאל
paletteGrid.innerHTML = "";
PRESET_COLORS.forEach(color => {
    const dot = document.createElement("div");
    dot.className = "color-circle";
    dot.style.backgroundColor = color;
    dot.onclick = () => {
        if (activeFolderForColor) {
            changeColor(activeFolderForColor, color);
            colorModal.classList.add("hidden");
        }
    };
    paletteGrid.appendChild(dot);
});

closePaletteBtn.onclick = () => colorModal.classList.add("hidden");

// רינדור עץ התיקיות
let sortMode = false;
let favSort = false; // מצב סידור של המועדפים (ואז מוצגת רק תיקיית המועדפים)
function setSortMode(on, fav) {
    sortMode = !!on;
    favSort = sortMode && !!fav;
    const hint = document.getElementById("sortHint");
    if (hint) hint.innerText = favSort ? "✋ גרור את ☰ כדי לקבוע את סדר המועדפים"
        : "✋ גרור את ☰ כדי לשנות מקום. שחרר על שורה = לפניה/אחריה, באמצע תיקייה = לתוכה";
    const bar = document.getElementById("sortBar");
    if (bar) bar.classList.toggle("hidden", !sortMode);
    sidebarArea.classList.toggle("sort-mode", sortMode);
    renderLibrary();
}

function renderLibrary() {
    if (favSort && !favoriteSongs().length) { setSortMode(false); return; }
    libraryContainer.innerHTML = "";
    const favElement = createFavoritesElement();
    if (favElement) libraryContainer.appendChild(favElement);
    if (favSort) return;
    const rootElement = createTreeElement(myLibrary);
    rootElement.classList.add("tree-root");
    libraryContainer.appendChild(rootElement);
    renderRecentSongs();
}

// ===== מועדפים =====
// תיקיית "מועדפים" לא נשמרת בספרייה: היא נבנית בכל ציור מהשירים שמסומנים fav, משתי הספריות יחד.
// fav = מספר שקובע את הסדר: הגבוה למעלה. שיר חדש מקבל את השעה הנוכחית, ולכן נכנס ראשון.
// true = סומן בגרסה הראשונה (בלי סדר): אחרי כל השאר, לפי הסדר בספרייה
function favOrder(node) { return typeof node.fav === "number" ? node.fav : 0; }
function favoriteSongs() {
    const favs = [];
    const walk = n => { if (n.type === "file") { if (n.fav) favs.push(n); } else (n.children || []).forEach(walk); };
    walk(libs.he);
    walk(libs.en);
    return favs.sort((a, b) => favOrder(b) - favOrder(a));
}
function newFavOrder() { return Math.max(Date.now(), ...favoriteSongs().map(n => favOrder(n) + 1)); }

// סדר שנקבע בגרירה: משנה רק את הסדר במועדפים, השיר נשאר בתיקייה שלו
function placeFavorite(draggedId, targetId, pos) {
    const list = favoriteSongs();
    const node = list.find(n => n.id === draggedId);
    if (!node || draggedId === targetId) return;
    const next = list.filter(n => n !== node);
    const i = next.findIndex(n => n.id === targetId);
    if (i < 0) return;
    next.splice(pos === "after" ? i + 1 : i, 0, node);
    if (next.every((n, k) => n === list[k])) return;
    const top = newFavOrder();
    next.forEach((n, k) => { n.fav = top - k; });
    saveLibrary();
}

function isFavOpen() { try { return localStorage.getItem("favOpen") !== "0"; } catch (e) { return true; } }

function createFavoritesElement() {
    if (sortMode && !favSort) return null;
    const favs = favoriteSongs();
    if (!favs.length) return null;

    const row = (icon, text, arrow) => {
        const div = document.createElement("div");
        div.className = "tree-item";
        const left = document.createElement("div");
        left.className = "item-left-controls";
        const side = document.createElement("span");
        side.className = arrow ? "toggle-arrow" : "toggle-placeholder";
        side.innerText = arrow;
        const title = document.createElement("div");
        title.className = "item-title";
        const iconSpan = document.createElement("span");
        iconSpan.className = "item-icon";
        iconSpan.innerText = icon;
        const textSpan = document.createElement("span");
        textSpan.innerText = text;
        title.append(iconSpan, textSpan);
        left.append(side, title);
        div.appendChild(left);
        return div;
    };

    const addMenu = (div, node) => {
        const bar = document.createElement("div");
        bar.className = "item-actions-bar";
        const dots = document.createElement("button");
        dots.className = "action-icon-btn menu-dots-btn";
        dots.innerText = "⋮";
        dots.title = "תפריט";
        dots.onclick = (e) => {
            e.stopPropagation();
            const r = dots.getBoundingClientRect();
            openContextMenu(r.left, r.bottom, node);
        };
        bar.appendChild(dots);
        div.appendChild(bar);
    };

    const open = favSort || isFavOpen();
    const li = document.createElement("li");
    li.className = "fav-folder" + (open ? " is-open" : "");
    const head = row("⭐", "מועדפים", open ? "▼" : "▶");
    if (!favSort) addMenu(head, { id: "favorites", type: "favorites" });
    head.addEventListener("click", () => {
        if (favSort) return;
        try { localStorage.setItem("favOpen", open ? "0" : "1"); } catch (e) {}
        renderLibrary();
    });
    li.appendChild(head);

    const ul = document.createElement("ul");
    ul.className = "tree-list";
    favs.forEach(node => {
        const item = document.createElement("li");
        const div = row("🎵", node.title || "", "");
        if (favSort) {
            item.dataset.id = node.id;
            const handle = document.createElement("span");
            handle.className = "sort-handle";
            handle.innerText = "☰";
            handle.title = "גרור כדי לשנות מקום";
            handle.addEventListener("pointerdown", (e) => startSortDrag(e, node, item, div));
            div.firstChild.prepend(handle);
        } else {
            div.addEventListener("click", () => openLibrarySong(node));
            addMenu(div, node);
        }
        item.appendChild(div);
        ul.appendChild(item);
    });
    li.appendChild(ul);
    return li;
}

function toggleFavorite(id) {
    const node = findLibNode(id);
    if (!node) return;
    if (node.fav) delete node.fav; else node.fav = newFavOrder();
    saveLibrary();
    if (!isReadOnlyOffline()) showToast(node.fav ? "⭐ נוסף למועדפים" : "הוסר מהמועדפים");
}

// ===== שירים אחרונים (מסך הפתיחה) =====
// מזהי השירים שנפתחו, מהחדש לישן. נשמר במכשיר בלבד, בנפרד לכל משתמש.
// שומרים קצת יותר ממה שמציגים, כדי שהרשימה תישאר מלאה גם אחרי מחיקת שיר
const RECENT_SHOW = 5, RECENT_KEEP = 15;
function recentKey() { return "recentSongs_" + window.libraryStorageKey; }
function readRecent() {
    try { const a = JSON.parse(localStorage.getItem(recentKey())); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function addRecentSong(id) {
    try { localStorage.setItem(recentKey(), JSON.stringify([id, ...readRecent().filter(x => x !== id)].slice(0, RECENT_KEEP))); } catch (e) {}
}
function renderRecentSongs() {
    const box = document.getElementById("recentSongs");
    if (!box) return;
    box.innerHTML = "";
    const songs = homeShown ? readRecent().map(findLibNode).filter(n => n && n.type === "file").slice(0, RECENT_SHOW) : [];
    box.classList.toggle("hidden", !songs.length);
    if (!songs.length) return;
    const title = document.createElement("div");
    title.className = "recent-title";
    title.innerText = "שירים אחרונים";
    box.appendChild(title);
    songs.forEach(node => {
        const b = document.createElement("button");
        b.className = "result-item";
        b.dir = "auto";
        b.innerText = "🎵 " + (node.title || "");
        b.onclick = () => openLibrarySong(node);
        box.appendChild(b);
    });
}

// ===== מעבר בין מסך הפתיחה לשיר / חיפוש =====
function leaveHome() {
    homeShown = false;
    renderRecentSongs();
    scheduleNavSync();
    return ++viewSeq;
}
function goHome() {
    viewSeq++;
    homeShown = true;
    clearSongView();
    searchResultsList = [];
    renderSearchResults();
    songDisplay.innerText = HOME_TEXT;
    songDisplay.style.direction = "rtl";
    songDisplay.style.textAlign = "right";
    renderRecentSongs();
    scrollSongToTop();
    scheduleNavSync();
}

function createTreeElement(node) {
    const li = document.createElement("li");
    li.dataset.id = node.id;
    if (node.isExpanded) {
        li.classList.add("is-open");
    }
    
    const itemDiv = document.createElement("div");
    itemDiv.className = "tree-item";
    itemDiv.draggable = node.id !== "root" && !sortMode;

    // עיצוב דינמי של צבע התיקייה והרקע שמאחורי הכותרת
    if (node.type === "folder" && node.id !== "root") {
        const folderColor = node.color || DEFAULT_FOLDER_COLOR;
        itemDiv.style.backgroundColor = hexToRgba(folderColor, 0.12);
        itemDiv.style.borderColor = hexToRgba(folderColor, 0.35);
    }

    // אירועי Drag & Drop
    itemDiv.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", node.id);
        e.stopPropagation();
    });

    itemDiv.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (node.type === "folder") {
            itemDiv.classList.add("drag-over-folder");
        } else {
            itemDiv.classList.add("drag-over-item");
        }
    });

    itemDiv.addEventListener("dragleave", () => {
        itemDiv.classList.remove("drag-over-folder", "drag-over-item");
    });
    
    itemDiv.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        itemDiv.classList.remove("drag-over-folder", "drag-over-item");
        
        const draggedId = e.dataTransfer.getData("text/plain");
        if (draggedId && draggedId !== node.id) {
            if (node.type === "folder") {
                moveItem(draggedId, node.id);
            } else {
                reorderBefore(draggedId, node.id);
            }
        }
    });

    // קליק ימני במחשב. במכשיר מגע לחיצה ארוכה לא פותחת תפריט (כדי שאפשר יהיה לגרור). התפריט נפתח מהכפתור ⋮
    itemDiv.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isTouchPrimary()) return;
        openContextMenu(e.clientX, e.clientY, node);
    });

    // צד ימין: סמן חץ + אייקון + שם
    const leftControls = document.createElement("div");
    leftControls.className = "item-left-controls";

    if (sortMode && node.id !== "root") {
        const handle = document.createElement("span");
        handle.className = "sort-handle";
        handle.innerText = "☰";
        handle.title = "גרור כדי לשנות מקום";
        handle.addEventListener("pointerdown", (e) => startSortDrag(e, node, li, itemDiv));
        handle.addEventListener("click", (e) => e.stopPropagation());
        leftControls.appendChild(handle);
    }

    if (node.type === "folder" && node.id !== "root") {
        const arrow = document.createElement("span");
        arrow.className = "toggle-arrow";
        arrow.innerText = node.isExpanded ? "▼" : "▶";
        arrow.onclick = (e) => {
            e.stopPropagation();
            node.isExpanded = !node.isExpanded;
            saveLocalOnly();
        };
        leftControls.appendChild(arrow);
    } else if (node.type === "file") {
        const placeholder = document.createElement("span");
        placeholder.className = "toggle-placeholder";
        leftControls.appendChild(placeholder);
    }

    const titleDiv = document.createElement("div");
    titleDiv.className = "item-title";
    const iconSpan = document.createElement("span");
    iconSpan.className = "item-icon";
    
    if (node.type === "folder") {
        // התיקייה הראשית תמיד בצבע העיצוב (אי אפשר לשנות לה צבע)
        const folderColor = node.id === "root" ? DEFAULT_FOLDER_COLOR : (node.color || DEFAULT_FOLDER_COLOR);
        // אייקון וקטורי SVG שמגיב לצבע שנבחר באופן מושלם
        iconSpan.innerHTML = `
            <svg class="folder-svg" viewBox="0 0 24 24" style="fill: ${folderColor}; width: 18px; height: 18px;">
                <path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
            </svg>
        `;
    } else {
        iconSpan.innerText = "🎵";
    }

    const textSpan = document.createElement("span");
    textSpan.innerText = node.name || node.title;
    titleDiv.appendChild(iconSpan);
    titleDiv.appendChild(textSpan);
    leftControls.appendChild(titleDiv);
    itemDiv.appendChild(leftControls);

    // צד שמאל: כפתורים גלויים (פלטת צבעים לתיקייה ומחיקה). לתיקייה הראשית רק ⋮ (תיקייה חדשה / סידור א-ב)
    {
        const actionsBar = document.createElement("div");
        actionsBar.className = "item-actions-bar";

        if (node.type === "folder" && node.id !== "root") {
            const colorBtn = document.createElement("button");
            colorBtn.className = "action-icon-btn";
            colorBtn.innerText = "🎨";
            colorBtn.title = "בחר צבע לתיקייה";
            colorBtn.onclick = (e) => {
                e.stopPropagation();
                openColorModal(node.id);
            };
            actionsBar.appendChild(colorBtn);
        }

        const delBtn = document.createElement("button");
        delBtn.className = "action-icon-btn delete-btn";
        delBtn.innerText = "🗑️";
        delBtn.title = "מחק";
        delBtn.onclick = (e) => {
            e.stopPropagation();
            deleteItem(node.id);
        };
        if (node.id !== "root") actionsBar.appendChild(delBtn);

        const dotsBtn = document.createElement("button");
        dotsBtn.className = "action-icon-btn menu-dots-btn";
        dotsBtn.innerText = "⋮";
        dotsBtn.title = "תפריט";
        dotsBtn.onclick = (e) => {
            e.stopPropagation();
            const r = dotsBtn.getBoundingClientRect();
            openContextMenu(r.left, r.bottom, node);
        };
        actionsBar.appendChild(dotsBtn);

        itemDiv.appendChild(actionsBar);
    }

    li.appendChild(itemDiv);

    // לחיצה על השורה
    itemDiv.addEventListener("click", () => {
        if (node.type === "folder") {
            if (node.id !== "root") {
                node.isExpanded = !node.isExpanded;
                saveLocalOnly();
            }
        } else if (!sortMode) {
            openLibrarySong(node);
        }
    });

    // ילדים
    if (node.type === "folder") {
        const ul = document.createElement("ul");
        ul.className = "tree-list";
        node.children.forEach(child => ul.appendChild(createTreeElement(child)));
        li.appendChild(ul);
    }
    return li;
}

// שחרור באזור הראשי
rootDropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    rootDropZone.classList.add("drag-active");
});
rootDropZone.addEventListener("dragleave", () => rootDropZone.classList.remove("drag-active"));
rootDropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    rootDropZone.classList.remove("drag-active");
    const draggedId = e.dataTransfer.getData("text/plain");
    if (draggedId) moveItem(draggedId, "root");
});

sidebarArea.addEventListener("contextmenu", (e) => {
    if (e.target === sidebarArea || e.target === libraryContainer) {
        e.preventDefault();
        if (isTouchPrimary()) return;
        openContextMenu(e.clientX, e.clientY, myLibrary);
    }
});

window.addEventListener("click", () => contextMenu.classList.add("hidden"));

// תפריט קליק ימני
function openContextMenu(x, y, node) {
    contextMenuList.innerHTML = "";
    const otherLibLabel = langOf(node.id) === "he" ? "העבר לספרייה האנגלית" : "העבר לספרייה העברית";

    if (node.type === "favorites") {
        contextMenuList.innerHTML = `<li onclick="setSortMode(true, true)">✋ סידור (גרירה)</li>`;
    } else if (node.id === "root") {
        contextMenuList.innerHTML = `
            <li onclick="createFolder('root')">➕ תיקייה חדשה</li>
            <li onclick="newSong('root')">🎵 הוסף שיר ידנית</li>
            <li onclick="sortFolder('root')">🔤 סדר לפי א-ב</li>
            <li onclick="setSortMode(true)">✋ סידור (גרירה)</li>
        `;
    } else if (node.type === "folder") {
        contextMenuList.innerHTML = `
            <li onclick="createFolder('${node.id}')">➕ תת-תיקייה חדשה</li>
            <li onclick="newSong('${node.id}')">🎵 הוסף שיר ידנית</li>
            <li onclick="renameItem('${node.id}')">✏️ שנה שם</li>
            <li onclick="openColorModal('${node.id}')">🎨 בחר צבע</li>
            <li onclick="sortFolder('${node.id}')">🔤 סדר לפי א-ב</li>
            <li onclick="setSortMode(true)">✋ סידור (גרירה)</li>
            <li onclick="openMoveModal('${node.id}')">📂 העבר לתיקייה...</li>
            <li onclick="moveItem('${node.id}', 'root')">📤 העבר לתיקייה הראשית</li>
            <li onclick="moveToOtherLibrary('${node.id}')">🔁 ${otherLibLabel}</li>
            <div class="context-divider"></div>
            <li class="danger" onclick="deleteItem('${node.id}')">🗑️ מחק תיקייה</li>
        `;
    } else {
        contextMenuList.innerHTML = `
            <li onclick="toggleFavorite('${node.id}')">${node.fav ? "☆ הסר מהמועדפים" : "⭐ הוסף למועדפים"}</li>
            <li onclick="renameItem('${node.id}')">✏️ שנה שם שיר</li>
            <li onclick="duplicateSong('${node.id}')">📋 שכפל שיר</li>
            <li onclick="shareSong('${node.id}')">💬 שתף שיר</li>
            <li onclick="editSong('${node.id}')">✏️ ערוך שיר</li>
            <li onclick="openMoveModal('${node.id}')">📂 העבר לתיקייה...</li>
            <li onclick="moveItem('${node.id}', 'root')">📤 העבר לתיקייה הראשית</li>
            <li onclick="moveToOtherLibrary('${node.id}')">🔁 ${otherLibLabel}</li>
            <div class="context-divider"></div>
            <li class="danger" onclick="deleteItem('${node.id}')">🗑️ מחק שיר</li>
        `;
    }

    contextMenu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - 200))}px`;
    contextMenu.classList.remove("hidden");
    // לפי הגובה האמיתי של התפריט, כדי שהשורה האחרונה לא תצא מהמסך
    contextMenu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - contextMenu.offsetHeight - 4))}px`;
}

function openColorModal(folderId) {
    activeFolderForColor = folderId;
    colorModal.classList.remove("hidden");
}

function changeColor(folderId, color) {
    const info = findParentAndNode(myLibrary, folderId);
    if (info && info.node.type === "folder") {
        info.node.color = color;
        saveLibrary();
    }
}

// ניהול היררכיית קבצים
function findParentAndNode(current, targetId, parent = null) {
    if (current.id === targetId) return { parent, node: current };
    if (current.children) {
        for (let child of current.children) {
            const res = findParentAndNode(child, targetId, current);
            if (res) return res;
        }
    }
    return null;
}

// הספרייה שבה נמצא הפריט. לא תמיד הפעילה: במועדפים יש שירים משתי הספריות
function langOf(id) {
    const other = activeLang === "he" ? "en" : "he";
    return id !== "root" && !findParentAndNode(myLibrary, id) && findParentAndNode(libs[other], id) ? other : activeLang;
}

function moveItem(itemId, newParentId) {
    const lib = libs[langOf(itemId)];
    const itemInfo = findParentAndNode(lib, itemId);
    const newParentInfo = findParentAndNode(lib, newParentId);
    
    if (itemInfo && newParentInfo && newParentInfo.node.type === "folder") {
        let temp = newParentInfo.node;
        while(temp) {
            if (temp.id === itemId) return;
            const tempInfo = findParentAndNode(lib, temp.id);
            temp = tempInfo ? tempInfo.parent : null;
        }
        itemInfo.parent.children = itemInfo.parent.children.filter(c => c.id !== itemId);
        newParentInfo.node.children.push(itemInfo.node);
        newParentInfo.node.isExpanded = true;
        saveLibrary();
    }
}

function reorderBefore(draggedId, targetId) {
    const draggedInfo = findParentAndNode(myLibrary, draggedId);
    const targetInfo = findParentAndNode(myLibrary, targetId);
    
    if (draggedInfo && targetInfo) {
        draggedInfo.parent.children = draggedInfo.parent.children.filter(c => c.id !== draggedId);
        const targetIndex = targetInfo.parent.children.findIndex(c => c.id === targetId);
        targetInfo.parent.children.splice(targetIndex, 0, draggedInfo.node);
        saveLibrary();
    }
}

// מיקום פריט ליד פריט אחר או בתוך תיקייה. pos: "before" | "after" | "inside"
function placeItem(draggedId, targetId, pos) {
    if (draggedId === targetId) return false;
    const d = findParentAndNode(myLibrary, draggedId);
    const t = findParentAndNode(myLibrary, targetId);
    if (!d || !t || !d.parent) return false;
    // אסור להכניס תיקייה לתוך עצמה או לתוך מה שבתוכה
    if (d.node.type === "folder" && findParentAndNode(d.node, targetId)) return false;
    let destParent = pos === "inside" ? t.node : t.parent;
    if (!destParent || destParent.type !== "folder") return false;
    d.parent.children = d.parent.children.filter(c => c.id !== draggedId);
    if (pos === "inside") {
        destParent.children.push(d.node);
        destParent.isExpanded = true;
    } else {
        let idx = destParent.children.findIndex(c => c.id === targetId);
        if (pos === "after") idx++;
        destParent.children.splice(idx, 0, d.node);
    }
    saveLibrary();
    return true;
}

// גרירה במצב סידור (עובד באצבע ובעכבר): תופסים את הידית ☰ ומזיזים
function startSortDrag(e, node, li, itemDiv) {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    const ghost = document.createElement("div");
    ghost.className = "sort-ghost";
    ghost.innerText = node.name || node.title || "";
    document.body.appendChild(ghost);
    itemDiv.classList.add("sort-dragging");
    let target = null; // { id, pos, el }
    const clear = () => {
        libraryContainer.querySelectorAll(".drop-before,.drop-after,.drop-inside")
            .forEach(el => el.classList.remove("drop-before", "drop-after", "drop-inside"));
    };
    const move = (ev) => {
        ghost.style.left = (ev.clientX + 12) + "px";
        ghost.style.top = (ev.clientY - 14) + "px";
        // גלילה אוטומטית של הסרגל כשהאצבע ליד הקצה
        const r = sidebarArea.getBoundingClientRect();
        if (ev.clientY < r.top + 50) sidebarArea.scrollTop -= 12;
        else if (ev.clientY > r.bottom - 50) sidebarArea.scrollTop += 12;
        clear();
        target = null;
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const row = el && el.closest ? el.closest(".tree-item") : null;
        if (!row || !libraryContainer.contains(row)) return;
        const tli = row.parentElement;
        const tid = tli.dataset.id;
        if (li.contains(tli)) return; // לא על עצמו או על מה שבתוכו
        const rect = row.getBoundingClientRect();
        const y = (ev.clientY - rect.top) / rect.height;
        if (favSort) {
            if (!tid) return; // כותרת המועדפים
            target = { id: tid, pos: y < 0.5 ? "before" : "after" };
            row.classList.add("drop-" + target.pos);
            return;
        }
        const info = findParentAndNode(myLibrary, tid);
        if (!info) return;
        let pos;
        if (tid === "root") pos = "inside";
        else if (info.node.type === "folder") pos = y < 0.28 ? "before" : (y > 0.72 && !info.node.isExpanded ? "after" : "inside");
        else pos = y < 0.5 ? "before" : "after";
        target = { id: tid, pos };
        row.classList.add("drop-" + pos);
    };
    const finish = (ev, cancel) => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", cancelUp);
        ghost.remove();
        clear();
        itemDiv.classList.remove("sort-dragging");
        if (!cancel && target) (favSort ? placeFavorite : placeItem)(node.id, target.id, target.pos);
    };
    const up = (ev) => finish(ev, false);
    const cancelUp = (ev) => finish(ev, true);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancelUp);
    move(e);
}

function duplicateSong(songId) {
    const info = findParentAndNode(libs[langOf(songId)], songId);
    if (info && info.node.type === "file") {
        const copy = JSON.parse(JSON.stringify(info.node));
        copy.id = "song_" + Date.now();
        delete copy.fav;
        copy.title = (copy.title || copy.name) + " (עותק)";
        info.parent.children.push(copy);
        saveLibrary();
    }
}

// סידור לפי א-ב של מה שבתוך התיקייה (רק הרמה הזאת): קודם תיקיות, אחר כך שירים
function sortFolder(folderId) {
    const info = findParentAndNode(myLibrary, folderId);
    if (!info || info.node.type !== "folder") return;
    const label = c => ((c.type === "folder" ? c.name : c.title) || "").trim();
    info.node.children.sort((a, b) =>
        (a.type === "folder" ? 0 : 1) - (b.type === "folder" ? 0 : 1) ||
        label(a).localeCompare(label(b), ["he", "en"], { numeric: true, sensitivity: "base" }));
    saveLibrary();
    showToast("🔤 סודר לפי א-ב");
}

// שיתוף שיר (וואטסאפ וכו'): הטקסט עם הטון השמור בשיר.
// ``` = גופן ברוחב קבוע בוואטסאפ, כדי שהאקורדים יישארו מעל המילים.
// בשיר בעברית שורת אקורדים מקבלת סימן כיוון ימין-לשמאל בלתי נראה (כמו במסך: מיושרת לימין)
async function shareSong(id) {
    const node = findLibNode(id);
    if (!node) return;
    const he = songLang(node) === "he";
    const body = (node.transpose ? transposeText(node.content || "", node.transpose) : (node.content || ""))
        .split("\n").map(line => he && isChordLine(line) ? "‏" + line.replace(/(\S)(\s*)$/, "$1‎$2") : line)
        .join("\n").replace(/\s+$/, "");
    const text = (node.title || "") + "\n\n```" + body + "```";
    if (navigator.share) {
        try { await navigator.share({ title: node.title || "Shiron", text }); } catch (e) { /* המשתמש סגר את חלון השיתוף */ }
        return;
    }
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
}

function createFolder(parentId) {
    const folderName = prompt("הכנס שם לתיקייה החדשה:");
    if (!folderName) return;
    const parentInfo = findParentAndNode(myLibrary, parentId);
    if (parentInfo && parentInfo.node.type === "folder") {
        parentInfo.node.children.push({
            id: "folder_" + Date.now(),
            type: "folder",
            name: folderName,
            color: DEFAULT_FOLDER_COLOR,
            isExpanded: true,
            children: []
        });
        saveLibrary();
    }
}

function renameItem(id) {
    const info = findParentAndNode(libs[langOf(id)], id);
    if (info) {
        const newName = prompt("הכנס שם חדש:", info.node.name || info.node.title);
        if (newName) {
            if (info.node.type === "folder") info.node.name = newName;
            else info.node.title = newName;
            saveLibrary();
        }
    }
}

function deleteItem(id) {
    const lang = langOf(id);
    const target = findParentAndNode(libs[lang], id);
    if (!target) return;
    const n = target.node;
    const inside = n.type === "folder" ? countSongs(n) : 0;
    const msg = n.type === "folder"
        ? `למחוק את התיקייה "${n.name}"` + (inside === 1 ? " ואת השיר שבתוכה?" : inside ? ` ואת ${inside} השירים שבתוכה?` : "?")
        : `למחוק את השיר "${n.title}"?`;
    if (confirm(msg)) {
        const info = findParentAndNode(libs[lang], id);
        if (info) {
            const undo = { node: info.node, lang, parentId: info.parent.id,
                index: info.parent.children.findIndex(c => c.id === id), key: window.libraryStorageKey };
            info.parent.children = info.parent.children.filter(c => c.id !== id);
            saveLibrary();
            // השיר שמוצג נמחק (בעצמו או בתוך תיקייה שנמחקה)
            if (currentLibNodeId && !findLibNode(currentLibNodeId)) goHome();
            showUndo(undo);
        }
    }
}

// ===== ביטול מחיקה: כמה שניות אחרי המחיקה אפשר להחזיר את מה שנמחק =====
const UNDO_MS = 8000;
let undoData = null, undoTimer = null;
function hideUndo() {
    clearTimeout(undoTimer);
    undoData = null;
    document.getElementById("undoToast")?.classList.add("hidden");
}
function showUndo(data) {
    const box = document.getElementById("undoToast");
    if (!box) return;
    clearTimeout(undoTimer);
    undoData = data;
    document.getElementById("undoText").innerText = "נמחק: " + (data.node.name || data.node.title || "");
    box.classList.remove("hidden");
    undoTimer = setTimeout(hideUndo, UNDO_MS);
}
function undoDelete() {
    const u = undoData;
    hideUndo();
    // בינתיים הוחלף חשבון: לא מכניסים שיר של חשבון אחד לספרייה של אחר
    if (!u || u.key !== window.libraryStorageKey || findLibNode(u.node.id)) return;
    // התיקייה נמצאת מחדש לפי המזהה (הספרייה אולי התעדכנה מהענן בינתיים). אם נעלמה - לראשית
    const info = findParentAndNode(libs[u.lang], u.parentId);
    const parent = info && info.node.type === "folder" ? info.node : libs[u.lang];
    parent.children.splice(Math.min(u.index, parent.children.length), 0, u.node);
    saveLibrary();
    if (!isReadOnlyOffline()) showToast("↩️ המחיקה בוטלה");
}
document.getElementById("undoBtn")?.addEventListener("click", undoDelete);

addFolderBtnRoot.addEventListener("click", () => createFolder("root"));

// חיפוש שיר
const SCRAPER_URL = "https://chords-scraper.onrender.com";

// השרת החינמי נרדם אחרי כרבע שעה בלי שימוש. מעירים אותו כבר כשהאפליקציה נפתחת / כשנוגעים בתיבת החיפוש
let lastWakePing = 0;
function wakeServer() {
    if (Date.now() - lastWakePing < 5 * 60 * 1000) return;
    lastWakePing = Date.now();
    fetch(SCRAPER_URL + "/health").catch(() => {});
}
wakeServer();
searchInput.addEventListener("focus", wakeServer);

searchInput.addEventListener("keypress", (e) => { if (e.key === "Enter") performSearch(); });
searchBtn.addEventListener("click", performSearch);

async function performSearch() {
    const searchTerm = searchInput.value.trim();
    if (!searchTerm) return;

    const seq = leaveHome();
    songDisplay.innerText = "⏳ מחפש את השיר... (אם השרת היה רדום זה יכול לקחת עד דקה)";
    clearSongView();
    searchResultsList = [];
    renderSearchResults();

    try {
        const res = await fetch(`${SCRAPER_URL}/scrape?q=${encodeURIComponent(searchTerm)}`);
        const data = await res.json();
        if (seq !== viewSeq) return; // בינתיים נפתח משהו אחר
        if (!res.ok) throw new Error(data.error);
        showSearchedSong(data, searchTerm);
        searchResultsList = Array.isArray(data.results) ? data.results : [];
        renderSearchResults(data.url);
    } catch (err) {
        if (seq !== viewSeq) return;
        songDisplay.innerText = `❌ לא הצלחתי למצוא את השיר: ${err.message}\n\nנסה שוב בעוד רגע, או נסה לנסח את החיפוש אחרת (למשל: שם שיר + שם אמן).`;
    }
}

// מנקה את אזור השיר לפני חיפוש / כשאין שיר
function clearSongView() {
    sourceInfo.classList.add("hidden");
    saveBtn.classList.add("hidden");
    currentSongData = null;
    currentLibNodeId = null;
    stopAutoScroll();
    updateSaveChangesBtn();
    updateWakeLock();
    updateSongTools();
}

function showSearchedSong(data, fallbackTitle) {
    currentSongData = {
        id: "song_" + Date.now(),
        type: "file",
        title: data.title || fallbackTitle,
        source: data.source || 'Tab4U',
        content: data.content,
        transpose: 0
    };
    currentLibNodeId = null;
    displayCurrentSong();
    scrollSongToTop();
    saveBtn.classList.remove("hidden");
    updateSaveChangesBtn();
}

// ===== בחירה מתוך עד 5 תוצאות חיפוש =====
const searchResultsEl = document.getElementById("searchResults");
let searchResultsList = [];
let searchResultsOpen = false;

function renderSearchResults(currentUrl) {
    searchResultsEl.innerHTML = "";
    if (searchResultsList.length < 2) { searchResultsEl.classList.add("hidden"); return; }
    if (currentUrl !== undefined) { searchResultsEl.dataset.current = currentUrl || ""; searchResultsOpen = false; }
    const cur = searchResultsEl.dataset.current;
    const toggle = document.createElement("button");
    toggle.className = "results-toggle";
    toggle.innerText = searchResultsOpen ? "▲ הסתר תוצאות" : "🔎 לא השיר הנכון? בחר מתוך " + searchResultsList.length + " תוצאות";
    toggle.onclick = () => { searchResultsOpen = !searchResultsOpen; renderSearchResults(); };
    searchResultsEl.appendChild(toggle);
    if (searchResultsOpen) {
        searchResultsList.forEach(r => {
            const b = document.createElement("button");
            b.className = "result-item" + (r.url === cur ? " current" : "");
            b.dir = "auto";
            b.innerText = (r.url === cur ? "✓ " : "") + r.title + "  ·  " + r.source;
            b.onclick = () => pickSearchResult(r);
            searchResultsEl.appendChild(b);
        });
    }
    searchResultsEl.classList.remove("hidden");
}

async function pickSearchResult(r) {
    if (r.url === searchResultsEl.dataset.current) { searchResultsOpen = false; renderSearchResults(); return; }
    const seq = leaveHome();
    clearSongView();
    searchResultsOpen = false;
    renderSearchResults();
    songDisplay.innerText = "⏳ טוען את " + r.title + "...";
    try {
        const res = await fetch(`${SCRAPER_URL}/song?url=${encodeURIComponent(r.url)}`);
        const data = await res.json();
        if (seq !== viewSeq) return; // בינתיים נפתח משהו אחר
        if (!res.ok) throw new Error(data.error);
        showSearchedSong({ ...data, title: data.title || r.title }, r.title);
        renderSearchResults(r.url);
    } catch (err) {
        if (seq !== viewSeq) return;
        songDisplay.innerText = `❌ לא הצלחתי לטעון את השיר: ${err.message}\n\nנסה שוב, או בחר תוצאה אחרת.`;
    }
}

// שפת השיר: אם יש בו אותיות עבריות - עברית, אחרת אנגלית
function songLang(song) {
    return /[\u0590-\u05FF]/.test((song.content || "") + " " + (song.title || "")) ? "he" : "en";
}

// שמירת שיר מהחיפוש: קודם בוחרים תיקייה (בספרייה של שפת השיר). אין תיקיות -> נשמר ישר בראשית
let savingSearchedSong = false;
saveBtn.addEventListener("click", () => {
    if (!currentSongData || savingSearchedSong) return; // לחיצה כפולה לא שומרת פעמיים
    const song = currentSongData;
    const lang = songLang(song);
    if (!libs[lang].children.some(c => c.type === "folder")) { saveSearchedSong(song, lang, "root"); return; }
    openFolderPicker("לאיזו תיקייה לשמור?", libs[lang],
        { rootLabel: "📚 " + (lang === "he" ? "הספרייה העברית" : "הספרייה האנגלית") + " (בלי תיקייה)" },
        folder => saveSearchedSong(song, lang, folder.id));
});

function newSongId() { return "song_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7); }

function saveSearchedSong(song, lang, folderId) {
    if (savingSearchedSong || currentSongData !== song) return;
    savingSearchedSong = true;
    // התיקייה נמצאת מחדש לפי המזהה (הספרייה אולי התעדכנה מהענן בזמן שהחלון היה פתוח)
    const info = folderId !== "root" && findParentAndNode(libs[lang], folderId);
    const folder = info && info.node.type === "folder" ? info.node : libs[lang];
    // מזהה חדש וייחודי בכל שמירה (אחרת שני עותקים עם אותו מזהה נמחקים יחד)
    const id = newSongId();
    folder.children.push({ ...song, id });
    addRecentSong(id);
    if (folder.id !== "root") folder.isExpanded = true;
    saveLibrary();
    if (lang !== activeLang) switchLibrary(lang, true);
    const where = folder.id === "root" ? (lang === "he" ? "ספרייה העברית" : "ספרייה האנגלית") : "תיקייה \"" + folder.name + "\"";
    saveBtn.innerText = "✅ נשמר ב" + where + "!";
    setTimeout(() => { saveBtn.innerText = "💾 שמור שיר"; saveBtn.classList.add("hidden"); savingSearchedSong = false; }, 2500);
}

function escapeHtml(t) {
    return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// הטקסט המוצג: המקור אחרי שינוי הטון השמור בשיר. האקורדים עטופים כדי שאפשר יהיה לצבוע אותם
function songHtml(content, steps) {
    const text = steps ? transposeText(content, steps) : content;
    return text.split("\n").map(line => {
        if (!isChordLine(line)) return escapeHtml(line);
        const html = line.replace(/\S+/g, tok => CHORD_RE.test(tok) ? '<span class="chord">' + escapeHtml(tok) + '</span>' : escapeHtml(tok));
        // סימן כיוון שמאל-לימין בלתי נראה אחרי האקורד האחרון: בשיר בעברית "#" בסוף השורה
        // נצמד אחרת לצד העברי ומוצג הפוך ("#F" במקום "F#")
        return html.replace(/(\S)(\s*)$/, "$1\u200E$2");
    }).join("\n");
}

function displayCurrentSong() {
    if (!currentSongData) return;
    sourceInfo.innerText = `מקור: ${currentSongData.source}`;
    updateSourceInfo();
    songDisplay.innerHTML = songHtml(currentSongData.content || "", currentSongData.transpose || 0);
    // שירים בעברית מיושרים לימין, שירים באנגלית לשמאל (אחרת האקורדים לא מתיישרים מעל המילים)
    const isHebrew = /[\u0590-\u05FF]/.test(currentSongData.content);
    songDisplay.style.direction = isHebrew ? "rtl" : "ltr";
    songDisplay.style.textAlign = isHebrew ? "right" : "left";
    updateWakeLock();
    updateSongTools();
}

// כפתורי הגלילה (הצף מופיע רק כששיר פתוח), וכפתור העריכה רק לשיר מהספרייה
function updateSongTools() {
    updateScrollButtons();
    const editable = !!(currentSongData && currentLibNodeId && currentSongData.id === currentLibNodeId && findLibNode(currentLibNodeId));
    document.getElementById("editSongBtn").classList.toggle("hidden", !editable);
    updateTransposeChip();
    if (!capoModal.classList.contains("hidden")) renderCapoModal();
}

// שורת "מקור" מוצגת רק לבעלי האפליקציה (כשהם מחוברים עם אחד החשבונות האלה)
const SOURCE_VIEWERS = ["talbus96@gmail.com", "tal123t123@gmail.com"];
function updateSourceInfo() {
    const acc = window.getAccount && window.getAccount();
    const owner = !!(acc && SOURCE_VIEWERS.includes((acc.email || "").toLowerCase()));
    sourceInfo.classList.toggle("hidden", !(owner && currentSongData && currentSongData.source));
}

// פתיחת שיר מהספרייה (מהעץ, מהחיפוש בספרייה או מרשימת הופעה)
function openLibrarySong(node) {
    addRecentSong(node.id);
    leaveHome();
    currentSongData = { ...node, transpose: node.transpose || 0 };
    currentLibNodeId = node.id;
    searchResultsList = [];
    renderSearchResults();
    stopAutoScroll();
    displayCurrentSong();
    scrollSongToTop();
    saveBtn.classList.add("hidden");
    updateSaveChangesBtn();
}

function scrollSongToTop() {
    const sc = document.querySelector(".main-content");
    if (sc) sc.scrollTop = 0;
}

// טרנספוזיציה
const SHARP_SCALE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_SCALE  = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

// אקורד שלם: שורש + סיומת (m, maj7, sus4, add9, 7b5...) + בס אופציונלי אחרי /
const CHORD_RE = /^([A-G][#b]?)((?:m|maj|min|M|dim|aug|sus|add|\+|°|-)?\d{0,2}(?:(?:sus|add|maj|dim|aug|m|b|#|\+|-)?\d{1,2}){0,4}(?:\([^)]*\))?)(?:\/([A-G][#b]?))?$/;

function shiftNote(note, steps) {
    const useFlats = note.length === 2 && note[1] === "b";
    const list = useFlats ? FLAT_SCALE : SHARP_SCALE;
    let index = list.indexOf(note);
    if (index === -1) index = (useFlats ? SHARP_SCALE : FLAT_SCALE).indexOf(note);
    if (index === -1) return note;
    return list[(((index + steps) % 12) + 12) % 12];
}

function transposeChord(token, steps) {
    const m = token.match(CHORD_RE);
    if (!m) return token;
    return shiftNote(m[1], steps) + m[2] + (m[3] ? "/" + shiftNote(m[3], steps) : "");
}

// שורה נחשבת "שורת אקורדים" רק אם כל המילים בה הן אקורדים (או סימני מפריד)
function isChordLine(line) {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    let chords = 0;
    for (const t of tokens) {
        if (CHORD_RE.test(t)) chords++;
        else if (!/^(\||-|–|x\d+|\d+x|\/|:|\(|\))+$/i.test(t)) return false;
    }
    return chords > 0;
}

function transposeLine(line, steps) {
    // שומר על היישור מעל המילים: אם האקורד התארך/התקצר, מתאים את הרווחים אחריו
    let debt = 0;
    return line.replace(/(\S+)(\s*)/g, (full, token, spaces) => {
        const out = CHORD_RE.test(token) ? transposeChord(token, steps) : token;
        debt += out.length - token.length;
        let sp = spaces;
        if (debt > 0 && sp.length > 1) {
            const cut = Math.min(debt, sp.length - 1);
            sp = sp.slice(cut);
            debt -= cut;
        } else if (debt < 0 && sp.length > 0) {
            sp = sp + " ".repeat(-debt);
            debt = 0;
        }
        return out + sp;
    });
}

function transposeText(text, steps) {
    return text.split("\n").map(line => isChordLine(line) ? transposeLine(line, steps) : line).join("\n");
}

// שינוי הטון נשמר כהגדרה של השיר (transpose = מספר חצאי טונים). הטקסט המקורי לא משתנה
function changeTranspose(delta) {
    if (!currentSongData) return;
    let t = (currentSongData.transpose || 0) + delta;
    if (t > 11 || t < -11) t = 0; // סיבוב שלם = הטון המקורי
    currentSongData.transpose = t;
    displayCurrentSong();
    updateSaveChangesBtn();
}

document.getElementById("transposeUp").addEventListener("click", () => changeTranspose(1));
document.getElementById("transposeDown").addEventListener("click", () => changeTranspose(-1));

// ===== כיוון הגיטרה, המצב מול המקור וחישוב הקאפו =====
// הכיוון נשמר במכשיר בלבד (לא בענן). הערך = בכמה חצאי טונים הגיטרה מכוונת מתחת לסטנדרטי
const TUNINGS = [["standard", "סטנדרטי (E)", 0], ["halfdown", "חצי טון נמוך (Eb)", -1]];
const DEFAULT_TUNING = "standard";
let guitarTuning = DEFAULT_TUNING;
try { const tn = localStorage.getItem("guitarTuning"); if (TUNINGS.some(x => x[0] === tn)) guitarTuning = tn; } catch (e) {}

function tuningEntry() { return TUNINGS.find(x => x[0] === guitarTuning) || TUNINGS[0]; }
function tuningOffset() { return tuningEntry()[2]; }
function tuningName() { return tuningEntry()[1]; }
function songTranspose() { return (currentSongData && currentSongData.transpose) || 0; }

// חצאי טונים -> טונים, בכתיב שהבעלים ביקש: 0.5 / 1 / 2.5
function tonesNum(semis) { return (Math.abs(semis) / 2).toFixed(1).replace(/\.0$/, ""); }
function tonesText(semis) { return tonesNum(semis) + (Math.abs(semis) <= 2 ? " טון" : " טונים"); }

// קאפו רק מעלה את הצליל, כיוון נמוך מוריד אותו:
// (אקורד מוצג = מקור + transpose) + קאפו + כיוון = מקור  =>  קאפו = -transpose - כיוון
function capoFret() { return -songTranspose() - tuningOffset(); }

// האקורד הראשון בשיר (כדי להראות מקור -> מוצג)
function firstChord(content) {
    for (const line of (content || "").split("\n")) {
        if (!isChordLine(line)) continue;
        const tok = line.trim().split(/\s+/).find(x => CHORD_RE.test(x));
        if (tok) return tok;
    }
    return null;
}

// הצ'יפ הקטן ליד "עריכה": מופיע רק כשיש שינוי טון או כיוון לא סטנדרטי
const transposeInfoBtn = document.getElementById("transposeInfoBtn");
function updateTransposeChip() {
    const t = songTranspose();
    const show = !!currentSongData && (t !== 0 || tuningOffset() !== 0);
    transposeInfoBtn.classList.toggle("hidden", !show);
    if (!show) return;
    const sign = t > 0 ? "+" : (t < 0 ? "-" : "");
    transposeInfoBtn.innerHTML = "<span>\uD83C\uDFB5 " + sign + tonesNum(t) + "</span>" +
        (tuningOffset() !== 0 ? '<span class="chip-flat">\u266D</span>' : "");
}

const capoModal = document.getElementById("capoModal");
function renderCapoModal() {
    if (!currentSongData) return;
    const t = songTranspose();
    const fret = capoFret();
    const rows = [];
    rows.push("<div>האקורדים שמוצגים: <b>" +
        (t === 0 ? "המקור עצמו" : tonesText(t) + (t > 0 ? " מעל המקור" : " מתחת למקור")) + "</b></div>");
    const first = firstChord(currentSongData.content);
    if (first) {
        rows.push('<div>האקורד הראשון: <b dir="ltr">' + escapeHtml(first) +
            (t ? " \u2192 " + escapeHtml(transposeChord(first, t)) : "") + "</b></div>");
    }
    if (tuningOffset() !== 0) rows.push("<div>כיוון הגיטרה: <b>" + tuningName() + "</b></div>");
    document.getElementById("capoRows").innerHTML = rows.join("");

    const badge = document.getElementById("capoBadge");
    const note = document.getElementById("capoNote");
    if (fret > 0) { badge.innerText = "\uD83C\uDFB8 קאפו " + fret; note.innerText = ""; }
    else if (fret === 0) { badge.innerText = "\uD83C\uDFB8 בלי קאפו"; note.innerText = ""; }
    else {
        // קאפו לא מוריד: כשהצליל גבוה מהמקור אין סריג שמחזיר אליו
        badge.innerText = "\uD83C\uDFB8 אין קאפו";
        note.innerText = "קאפו רק מעלה. הורד " + tonesText(t + 1 + tuningOffset()) + " כדי לקבל קאפו 1.";
    }
}
function openCapoModal() {
    if (!currentSongData) return;
    renderCapoModal();
    capoModal.classList.remove("hidden");
}
function closeCapoModal() { capoModal.classList.add("hidden"); }

transposeInfoBtn.addEventListener("click", openCapoModal);
document.getElementById("capoCloseBtn").addEventListener("click", closeCapoModal);
capoModal.addEventListener("click", e => { if (e.target === capoModal) closeCapoModal(); });

// גודל גופן של השיר – נשמר במכשיר כדי שיישאר גם אחרי סגירת האפליקציה
const FONT_MIN = 10, FONT_MAX = 32;
const fontSizeLabel = document.getElementById("fontSizeLabel");
let songFontSize = parseInt(localStorage.getItem("songFontSize"), 10);
if (!songFontSize) songFontSize = window.innerWidth <= 768 ? 13 : 15;

function applyFontSize() {
    songDisplay.style.fontSize = songFontSize + "px";
    fontSizeLabel.innerText = songFontSize;
    try { localStorage.setItem("songFontSize", songFontSize); } catch (e) {}
}

function changeFontSize(delta) {
    songFontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, songFontSize + delta));
    applyFontSize();
}

document.getElementById("fontSmallerBtn").addEventListener("click", () => changeFontSize(-1));
document.getElementById("fontBiggerBtn").addEventListener("click", () => changeFontSize(1));
applyFontSize();

// ===== החלפת ספרייה (עברית / אנגלית) =====
const libHeBtn = document.getElementById("libHeBtn");
const libEnBtn = document.getElementById("libEnBtn");
const sidebarTitle = document.getElementById("sidebarTitle");
const appLayout = document.querySelector(".app-layout");
const toastEl = document.getElementById("toast");
const moveModal = document.getElementById("moveModal");
const moveFolderList = document.getElementById("moveFolderList");
let switching = false;
let toastTimer = null;

// מכשיר מגע (טלפון/טאבלט) לעומת עכבר
function isTouchPrimary() {
    try { return window.matchMedia("(pointer: coarse)").matches; } catch (e) { return false; }
}

function showToast(text) {
    toastEl.innerText = text;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
}

function updateLibraryUI() {
    const en = activeLang === "en";
    sidebarArea.classList.toggle("lang-en", en);
    appLayout.classList.toggle("lang-en", en);
    sidebarArea.dir = en ? "ltr" : "rtl";
    libHeBtn.classList.toggle("active", !en);
    libEnBtn.classList.toggle("active", en);
    sidebarTitle.innerText = en ? "📚 הספרייה האנגלית" : "📚 הספרייה העברית";
}

function switchLibrary(lang, animate) {
    if (lang !== "he" && lang !== "en") return;
    if (switching) return;
    const apply = () => {
        activeLang = lang;
        myLibrary = libs[lang];
        window.myLibrary = myLibrary;
        try { localStorage.setItem("activeLibLang", lang); } catch (e) {}
        updateLibraryUI();
        renderLibrary();
    };
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (lang === activeLang || !animate || !sidebarArea.animate || reduced || window.innerWidth <= 768) { apply(); return; }

    // "דלת מסתובבת": המגירה יוצאת לצד אחד ונכנסת מהצד השני
    switching = true;
    const toEnglish = lang === "en";
    const outX = toEnglish ? "120%" : "-120%";
    const inX = toEnglish ? "-120%" : "120%";
    const out = sidebarArea.animate([{ transform: "translateX(0)" }, { transform: "translateX(" + outX + ")" }],
        { duration: 220, easing: "ease-in", fill: "forwards" });
    out.onfinish = () => {
        apply();
        sidebarArea.animate([{ transform: "translateX(" + inX + ")" }, { transform: "translateX(0)" }],
            { duration: 260, easing: "ease-out" }).onfinish = () => { switching = false; };
        out.cancel();
    };
    out.oncancel = () => { /* ממשיכים כרגיל */ };
}

libHeBtn.addEventListener("click", () => switchLibrary("he", true));
libEnBtn.addEventListener("click", () => switchLibrary("en", true));

// העברת פריט (שיר או תיקייה) לספרייה השנייה
function moveToOtherLibrary(id) {
    const lang = langOf(id);
    const info = findParentAndNode(libs[lang], id);
    if (!info || !info.parent) return;
    const otherLang = lang === "he" ? "en" : "he";
    info.parent.children = info.parent.children.filter(c => c.id !== id);
    libs[otherLang].children.push(info.node);
    if (currentSongData && currentSongData.id === id) {
        // השיר שמוצג נשאר מוצג; רק הספרייה שלו השתנתה
    }
    saveLibrary();
    showToast("הועבר ל" + (otherLang === "he" ? "ספרייה העברית" : "ספרייה האנגלית"));
}

// חלון בחירת תיקייה: משמש את "העבר לתיקייה..." (מחליף גרירה במובייל) ואת "שמור שיר"
function openFolderPicker(title, lib, opts, onPick) {
    document.getElementById("moveTitle").innerText = title;
    moveFolderList.innerHTML = "";
    moveFolderList.dir = lib === libs.en ? "ltr" : "rtl";
    const addFolder = (folder, depth) => {
        if (folder.id === opts.excludeId) return; // לא מעבירים תיקייה לתוך עצמה או לתוך הצאצאים שלה
        const btn = document.createElement("button");
        btn.className = "move-folder-btn";
        btn.style.paddingInlineStart = (12 + depth * 16) + "px";
        const isCurrent = folder.id === opts.currentId;
        btn.innerText = (depth === 0 ? (opts.rootLabel || "📚 הספרייה הראשית") : "📁 " + folder.name) + (isCurrent ? "  (כאן)" : "");
        btn.disabled = isCurrent;
        btn.onclick = () => { moveModal.classList.add("hidden"); onPick(folder); };
        moveFolderList.appendChild(btn);
        (folder.children || []).filter(c => c.type === "folder").forEach(c => addFolder(c, depth + 1));
    };
    addFolder(lib, 0);
    moveModal.classList.remove("hidden");
}

function openMoveModal(itemId) {
    const lib = libs[langOf(itemId)];
    const info = findParentAndNode(lib, itemId);
    if (!info) return;
    openFolderPicker("העבר לתיקייה", lib, { excludeId: itemId, currentId: info.parent && info.parent.id },
        folder => moveItem(itemId, folder.id));
}
document.getElementById("closeMoveBtn").onclick = () => moveModal.classList.add("hidden");

// ===== שמירת שינויים בשיר (למשל טרנספוזיציה) =====
const saveChangesBtn = document.getElementById("saveChangesBtn");

function findLibNode(id) {
    for (const lang of ["he", "en"]) {
        const info = findParentAndNode(libs[lang], id);
        if (info && info.parent) return info.node;
    }
    return null;
}

function updateSaveChangesBtn() {
    const node = currentLibNodeId && findLibNode(currentLibNodeId);
    const show = !!(node && currentSongData && currentSongData.id === currentLibNodeId &&
        (node.content !== currentSongData.content || (node.transpose || 0) !== (currentSongData.transpose || 0)));
    saveChangesBtn.classList.toggle("hidden", !show);
}

saveChangesBtn.addEventListener("click", () => {
    const node = currentLibNodeId && findLibNode(currentLibNodeId);
    if (!node || !currentSongData) return;
    node.content = currentSongData.content;
    node.transpose = currentSongData.transpose || 0;
    saveLibrary();
    updateSaveChangesBtn();
    if (!isReadOnlyOffline()) showToast("✅ השינויים נשמרו בשיר");
});

// ===== עותקי אופליין =====
const OFFLINE_MAX = 5;
const offlineModal = document.getElementById("offlineModal");
const offlineList = document.getElementById("offlineList");

function readCopies() {
    try { const a = JSON.parse(localStorage.getItem("offlineCopies")); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function writeCopies(a) { localStorage.setItem("offlineCopies", JSON.stringify(a)); }
function activeCopyId() { try { return localStorage.getItem("offlineActiveId"); } catch (e) { return null; } }
function activeCopy() { const id = activeCopyId(); return id ? (readCopies().find(c => c.id === id) || null) : null; }
function countSongs(node) {
    if (!node) return 0;
    if (node.type === "file") return 1;
    return (node.children || []).reduce((n, c) => n + countSongs(c), 0);
}
function fmtDate(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString("he-IL") + " " + d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}

function updateOfflineBanner() {
    const b = document.getElementById("offlineBanner");
    if (!b) return;
    const c = activeCopy();
    if (window.libraryStorageKey === GUEST_LIB_KEY && c) {
        b.innerText = "📴 עותק אופליין של " + c.email + " (" + fmtDate(c.savedAt) + "). שינויים לא יישמרו.";
        b.classList.remove("hidden");
    } else {
        b.classList.add("hidden");
    }
    const icon = document.getElementById("accountOfflineIcon");
    if (icon) icon.classList.toggle("hidden", b.classList.contains("hidden"));
}
window.onAccountChange = () => { hideUndo(); updateOfflineBanner(); updateSourceInfo(); };
window.activeOfflineCopyEmail = function () { const c = activeCopy(); return c ? c.email : null; };

function activateCopyData(copy) {
    localStorage.setItem(GUEST_LIB_KEY, JSON.stringify(copy.he));
    localStorage.setItem(GUEST_LIB_KEY + "_en", JSON.stringify(copy.en));
    localStorage.setItem("offlineActiveId", copy.id);
}

function saveOfflineCopy() {
    const acc = window.getAccount && window.getAccount();
    if (!acc || !(window.isCloudReady && window.isCloudReady())) {
        showToast("צריך להיות מחובר ומסונכרן עם הענן כדי להוריד");
        return;
    }
    const data = window.getLibrariesForCloud();
    const songs = countSongs(data.he) + countSongs(data.en);
    const cur = activeCopy();
    if (cur && !confirm("עותק האופליין הפעיל שייך כרגע ל-" + cur.email + " (" + cur.songs + " שירים, " + fmtDate(cur.savedAt) + ").\nלהחליף אותו בעותק של " + acc.email + " (" + songs + " שירים)?")) return;
    let copies = readCopies();
    if (copies.length >= OFFLINE_MAX) {
        const victim = copies.find(c => c.id !== activeCopyId());
        if (!victim) return;
        if (!confirm("יש כבר " + OFFLINE_MAX + " עותקים. העותק הישן ביותר (" + victim.email + ", " + fmtDate(victim.savedAt) + ") יימחק. להמשיך?")) return;
        copies = copies.filter(c => c.id !== victim.id);
    }
    const copy = { id: "copy_" + Date.now(), email: acc.email, savedAt: new Date().toISOString(), songs: songs, he: data.he, en: data.en };
    copies.push(copy);
    try {
        writeCopies(copies);
        activateCopyData(copy);
    } catch (e) {
        showToast("אין מספיק מקום בטלפון לעותק נוסף");
        return;
    }
    updateOfflineBanner();
    showToast("✅ עותק אופליין נשמר: " + acc.email);
}

function activateCopy(id) {
    const c = readCopies().find(x => x.id === id);
    if (!c) return;
    try { activateCopyData(c); } catch (e) { showToast("אין מספיק מקום בטלפון"); return; }
    if (window.libraryStorageKey === GUEST_LIB_KEY) {
        replaceInPlace(libs.he, JSON.parse(JSON.stringify(c.he)));
        replaceInPlace(libs.en, JSON.parse(JSON.stringify(c.en)));
        renderLibrary();
            showToast("העותק הופעל");
    } else {
        showToast("העותק הוגדר כעותק האופליין. יוצג כשתתנתק או כשאין אינטרנט.");
    }
    updateOfflineBanner();
    openOfflineModal();
}

function deleteCopy(id) {
    if (id === activeCopyId()) { showToast("אי אפשר למחוק את העותק הפעיל"); return; }
    if (!confirm("למחוק את העותק?")) return;
    try { writeCopies(readCopies().filter(c => c.id !== id)); } catch (e) {}
    openOfflineModal();
}

function openOfflineModal() {
    offlineList.innerHTML = "";
    const copies = readCopies().slice().reverse();
    if (copies.length === 0) {
        offlineList.innerText = "אין עדיין עותקי אופליין. התחבר ולחץ על \"הורד לשימוש אופליין\".";
    }
    copies.forEach(c => {
        const row = document.createElement("div");
        row.className = "offline-row-item";
        const active = c.id === activeCopyId();
        const info = document.createElement("div");
        info.className = "offline-info";
        info.innerText = (active ? "✅ פעיל\n" : "") + c.email + "\n" + fmtDate(c.savedAt) + " · " + c.songs + " שירים";
        const btns = document.createElement("div");
        btns.className = "offline-btns";
        if (!active) {
            const a = document.createElement("button");
            a.innerText = "הפעל";
            a.onclick = () => activateCopy(c.id);
            const d = document.createElement("button");
            d.innerText = "🗑️";
            d.onclick = () => deleteCopy(c.id);
            btns.appendChild(a); btns.appendChild(d);
        }
        row.appendChild(info); row.appendChild(btns);
        offlineList.appendChild(row);
    });
    offlineModal.classList.remove("hidden");
}

document.getElementById("downloadOfflineBtn").addEventListener("click", saveOfflineCopy);
document.getElementById("manageOfflineBtn").addEventListener("click", () => {
    accountPanel.classList.add("hidden");
    openOfflineModal();
});

// ===== תפריט החשבון המתקפל =====
const accountPanel = document.getElementById("accountPanel");
document.getElementById("accountToggleBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    accountPanel.classList.toggle("hidden");
});
document.addEventListener("click", (e) => {
    if (!accountPanel.classList.contains("hidden") && !document.getElementById("accountMenu").contains(e.target)) {
        accountPanel.classList.add("hidden");
    }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") accountPanel.classList.add("hidden"); });
document.getElementById("closeOfflineBtn").addEventListener("click", () => offlineModal.classList.add("hidden"));
updateOfflineBanner();

updateLibraryUI();
renderLibrary();

// שליטה במגירת הניווט בנייד
const menuToggleBtn = document.getElementById("menuToggleBtn");
const closeSidebarBtn = document.getElementById("closeSidebarBtn");
const drawerOverlay = document.getElementById("drawerOverlay");

function openMobileDrawer() {
    sidebarArea.classList.add("open");
    drawerOverlay.classList.add("active");
}

function closeMobileDrawer() {
    sidebarArea.classList.remove("open");
    drawerOverlay.classList.remove("active");
}

if (menuToggleBtn) menuToggleBtn.addEventListener("click", openMobileDrawer);
if (closeSidebarBtn) closeSidebarBtn.addEventListener("click", closeMobileDrawer);
if (drawerOverlay) drawerOverlay.addEventListener("click", closeMobileDrawer);

// ===== חיפוש בתוך הספרייה (שתי הספריות, לפי שם השיר או מילים מתוכו) =====
const libSearchInput = document.getElementById("libSearchInput");
const libSearchResults = document.getElementById("libSearchResults");

function normSearch(t) { return String(t || "").toLowerCase().replace(/\s+/g, " ").trim(); }

function renderLibSearch() {
    const q = normSearch(libSearchInput.value);
    libraryContainer.classList.toggle("hidden", !!q);
    libSearchResults.classList.toggle("hidden", !q);
    if (!q) return;
    const byTitle = [], byContent = [];
    ["he", "en"].forEach(lang => {
        const walk = (n, path) => {
            if (n.type === "file") {
                if (normSearch(n.title).includes(q)) byTitle.push({ n, path });
                else if (normSearch(n.content).includes(q)) byContent.push({ n, path });
                return;
            }
            const p = n.id === "root" ? [lang === "he" ? "עברית" : "English"] : path.concat(n.name);
            (n.children || []).forEach(c => walk(c, p));
        };
        walk(libs[lang], []);
    });
    const all = byTitle.concat(byContent);
    libSearchResults.innerHTML = "";
    if (all.length === 0) { libSearchResults.innerText = "לא נמצאו שירים"; return; }
    all.forEach(({ n, path }) => {
        const b = document.createElement("button");
        b.className = "lib-search-item";
        const t = document.createElement("div");
        t.dir = "auto";
        t.innerText = "🎵 " + (n.title || "");
        const where = document.createElement("div");
        where.className = "lib-search-path";
        where.innerText = path.join(" › ") + (byContent.some(x => x.n === n) ? " · נמצא במילים" : "");
        b.appendChild(t); b.appendChild(where);
        b.onclick = () => openLibrarySong(n);
        libSearchResults.appendChild(b);
    });
}
libSearchInput.addEventListener("input", renderLibSearch);

// ===== מסך דולק כל עוד שיר פתוח =====
let wakeLock = null;
async function updateWakeLock() {
    const want = !!currentSongData && document.visibilityState === "visible";
    if (!("wakeLock" in navigator)) return;
    try {
        if (want && !wakeLock) {
            wakeLock = await navigator.wakeLock.request("screen");
            wakeLock.addEventListener("release", () => { wakeLock = null; });
        } else if (!want && wakeLock) {
            await wakeLock.release();
            wakeLock = null;
        }
    } catch (e) { /* הדפדפן לא אישר (למשל סוללה חלשה) - ממשיכים בלי */ }
}
// כשחוזרים לאפליקציה הדפדפן משחרר את המסך, אז מבקשים שוב
document.addEventListener("visibilitychange", updateWakeLock);

// ===== גלילה אוטומטית =====
// שני מקומות לאותם כפתורים: שורת הגלילה שמעל השיר, וכפתור צף שמופיע כשהשורה יצאה מהמסך
const scrollRow = document.getElementById("scrollRow");
const scrollFloat = document.getElementById("scrollFloat");
// פיקסלים לשנייה לכל דרגה. דרגה 3 (ברירת המחדל) = הדרגה האיטית ביותר שהייתה קודם
const SCROLL_SPEEDS = [4, 7, 10, 16, 22, 28, 34, 40, 46, 52, 58, 64];
const SCROLL_DEFAULT = 3;
let scrollSpeed = parseInt(localStorage.getItem("scrollLevel"), 10) || SCROLL_DEFAULT;
let scrollRaf = null, scrollLast = 0, scrollAcc = 0;
let scrollRowVisible = true;

function scrollerEl() { return document.querySelector(".main-content"); }

function scrollStep(now) {
    const sc = scrollerEl();
    const dt = Math.min(100, now - scrollLast);
    scrollLast = now;
    scrollAcc += SCROLL_SPEEDS[scrollSpeed - 1] * dt / 1000;
    const whole = Math.floor(scrollAcc);
    if (whole > 0) { sc.scrollTop += whole; scrollAcc -= whole; }
    if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1) { stopAutoScroll(); return; }
    scrollRaf = requestAnimationFrame(scrollStep);
}

function updateScrollButtons() {
    const running = !!scrollRaf;
    document.querySelectorAll(".js-scroll-toggle").forEach(b => {
        b.innerText = running ? (b.classList.contains("scroll-fab") ? "⏸" : "⏸ עצור") : (b.classList.contains("scroll-fab") ? "▶" : "▶ גלילה");
        b.title = running ? "עצור גלילה" : "גלילה אוטומטית";
        b.classList.toggle("on", running);
    });
    scrollFloat.classList.toggle("running", running);
    // הכפתור הצף: רק כששיר פתוח ושורת הגלילה לא נראית
    scrollFloat.classList.toggle("hidden", !currentSongData || scrollRowVisible);
}

function startAutoScroll() {
    if (!currentSongData) { showToast("פתח שיר כדי לגלול"); return; }
    if (scrollRaf) return;
    scrollLast = performance.now();
    scrollAcc = 0;
    scrollRaf = requestAnimationFrame(scrollStep);
    updateScrollButtons();
}

function stopAutoScroll() {
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    scrollRaf = null;
    updateScrollButtons();
}

function changeScrollSpeed(d) {
    scrollSpeed = Math.min(SCROLL_SPEEDS.length, Math.max(1, scrollSpeed + d));
    document.querySelectorAll(".js-scroll-speed").forEach(l => { l.innerText = scrollSpeed; });
    try { localStorage.setItem("scrollLevel", scrollSpeed); } catch (e) {}
}

document.querySelectorAll(".js-scroll-toggle").forEach(b => b.addEventListener("click", () => scrollRaf ? stopAutoScroll() : startAutoScroll()));
document.querySelectorAll(".js-scroll-slower").forEach(b => b.addEventListener("click", () => changeScrollSpeed(-1)));
document.querySelectorAll(".js-scroll-faster").forEach(b => b.addEventListener("click", () => changeScrollSpeed(1)));
changeScrollSpeed(0);

// האם שורת הגלילה שמעל השיר נראית על המסך (בגלילה אוטומטית או ידנית)
if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
        scrollRowVisible = entries[entries.length - 1].isIntersecting;
        updateScrollButtons();
    }).observe(scrollRow);
}

// ===== אקורדים צבעוניים ומצב לילה (נשמרים במכשיר) =====
const colorChordsBtn = document.getElementById("colorChordsBtn");
const nightModeBtn = document.getElementById("nightModeBtn");

function readFlag(key, def) { try { const v = localStorage.getItem(key); return v === null ? def : v === "1"; } catch (e) { return def; } }
function writeFlag(key, v) { try { localStorage.setItem(key, v ? "1" : "0"); } catch (e) {} }

let colorChords = readFlag("colorChords", true);
let nightMode = readFlag("nightMode", false);

function applyViewFlags() {
    songDisplay.classList.toggle("colored", colorChords);
    colorChordsBtn.classList.toggle("on", colorChords);
    document.body.classList.toggle("night", nightMode);
    nightModeBtn.classList.toggle("on", nightMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    // הפס העליון של הטלפון בצבע הכותרת של העיצוב
    const bar = getComputedStyle(document.documentElement).getPropertyValue("--green-dark").trim();
    if (meta) meta.setAttribute("content", nightMode ? "#0f1813" : (bar || "#2f6346"));
}
// ===== בחירת עיצוב (רשימת העיצובים: SHIRON_THEMES ב-index.html, הצבעים: style.css) =====
// ברירת המחדל: מגילה. הבחירה נשמרת רק כשהמשתמש לוחץ על עיצוב
const THEMES = (window.SHIRON_THEMES || [["scroll", "מגילה"]]).map(t => t[0]);
const DEFAULT_THEME = "scroll";
const themePicker = document.getElementById("themePicker");
(window.SHIRON_THEMES || []).forEach(([key, name]) => {
    const b = document.createElement("button");
    b.dataset.themePick = key;
    b.innerText = name;
    themePicker.appendChild(b);
});
function currentTheme() { const t = document.documentElement.dataset.theme; return THEMES.includes(t) ? t : DEFAULT_THEME; }
function applyTheme(t, save) {
    if (!THEMES.includes(t)) t = DEFAULT_THEME;
    document.documentElement.dataset.theme = t;
    if (save) { try { localStorage.setItem("shironTheme", t); } catch (e) {} }
    document.querySelectorAll("[data-theme-pick]").forEach(b => b.classList.toggle("on", b.dataset.themePick === t));
    applyViewFlags();
}
document.querySelectorAll("[data-theme-pick]").forEach(b => b.addEventListener("click", () => applyTheme(b.dataset.themePick, true)));

colorChordsBtn.addEventListener("click", () => { colorChords = !colorChords; writeFlag("colorChords", colorChords); applyViewFlags(); });
nightModeBtn.addEventListener("click", () => { nightMode = !nightMode; writeFlag("nightMode", nightMode); applyViewFlags(); });
applyTheme(currentTheme());

// ===== בחירת כיוון הגיטרה (ההגדרות) – משנה רק את החישוב מול המקור, לא את האקורדים המוצגים =====
const tuningPicker = document.getElementById("tuningPicker");
TUNINGS.forEach(([key, name]) => {
    const b = document.createElement("button");
    b.dataset.tuningPick = key;
    b.innerText = name;
    tuningPicker.appendChild(b);
});
function applyTuning(key, save) {
    if (!TUNINGS.some(x => x[0] === key)) key = DEFAULT_TUNING;
    guitarTuning = key;
    if (save) { try { localStorage.setItem("guitarTuning", key); } catch (e) {} }
    document.querySelectorAll("[data-tuning-pick]").forEach(b => b.classList.toggle("on", b.dataset.tuningPick === key));
    updateTransposeChip();
    if (!capoModal.classList.contains("hidden")) renderCapoModal();
}
document.querySelectorAll("[data-tuning-pick]").forEach(b => b.addEventListener("click", () => applyTuning(b.dataset.tuningPick, true)));
applyTuning(guitarTuning);

// ===== עריכה ידנית של שיר =====
const editModal = document.getElementById("editModal");
const editTitleInput = document.getElementById("editTitleInput");
const editContentInput = document.getElementById("editContentInput");

// נפתח מהתפריט ⋮ של שיר בספרייה
let editingId = null;
let newSongFolderId = null; // לא null = החלון פתוח להוספת שיר חדש (לתיקייה הזאת)
let editInitial = "";       // מה שהיה בחלון כשנפתח (הגרסה השמורה, לא הטיוטה)

// טיוטה: כל מה שמוקלד בחלון נשמר מיד במכשיר, עד "שמור" או "ביטול". יציאה בטעות ("חזור", סגירת האפליקציה)
// לא מוחקת טקסט: בפתיחה הבאה של אותו חלון הוא חוזר. לא שואלים confirm ב"חזור", כי כרום מתעלם מרשומות
// היסטוריה שנוספו בלי נגיעה בדף, ואז "חזור" שני היה יוצא מהאפליקציה
function draftsKey() { return "editDrafts_" + window.libraryStorageKey; }
function readDrafts() {
    try { const d = JSON.parse(localStorage.getItem(draftsKey())); return d && typeof d === "object" ? d : {}; } catch (e) { return {}; }
}
function setDraft(draft) {
    const all = readDrafts(), id = editingId || "new";
    if (draft) all[id] = draft; else if (all[id]) delete all[id]; else return;
    try { localStorage.setItem(draftsKey(), JSON.stringify(all)); } catch (e) {}
}
function onEditorInput() {
    updateEditorDir();
    setDraft(editorText() === editInitial ? null : { title: editTitleInput.value, content: editorContent(), initial: editInitial });
}

function openEditor(heading, hint, title, content) {
    stopAutoScroll();
    closeMobileDrawer();
    const h = document.getElementById("editHeading"), t = document.getElementById("editHint");
    if (h) h.innerText = heading;
    if (t) t.innerText = hint;
    editTitleInput.value = title;
    editContentInput.value = content;
    editInitial = editorText();
    const draft = readDrafts()[editingId || "new"];
    if (draft && draft.initial === editInitial) {
        editTitleInput.value = draft.title;
        editContentInput.value = draft.content;
        showToast("↩️ הוחזר הטקסט שלא שמרת");
    } else if (draft) setDraft(null); // השיר השתנה מאז (למשל ממכשיר אחר): הטיוטה כבר לא מתאימה
    updateEditorDir();
    markSharps();
    editModal.classList.remove("hidden");
}
function editorContent() { return editContentInput.value.replace(/#\u200E/g, "#"); }
function editorText() { return editTitleInput.value + "\n" + editorContent(); }
// הכיוון כמו במסך השיר, כדי שהרווחים ימקמו את האקורדים מעל אותן מילים
function updateEditorDir() {
    const t = editContentInput.value;
    editContentInput.dir = /[\u0590-\u05FF]/.test(t) || !t.trim() ? "rtl" : "ltr";
}
// "#" בסוף שורת אקורדים מוצג הפוך בכיוון עברי: מוסיפים אחריו סימן כיוון בלתי נראה (editorContent מוריד אותו).
// רק בפתיחה וביציאה מהתיבה, כדי לא להפריע לסמן ולמקלדת בזמן ההקלדה
function markSharps() {
    const t = editorContent().split("\n").map(l => isChordLine(l) ? l.replace(/#(\s*)$/, "#\u200E$1") : l).join("\n");
    if (t !== editContentInput.value) editContentInput.value = t;
}
editTitleInput.addEventListener("input", onEditorInput);
editContentInput.addEventListener("input", onEditorInput);
editContentInput.addEventListener("blur", markSharps);

// הוספת שיר ידנית. folderId = "root" -> הספרייה לפי שפת השיר, ובוחרים תיקייה בשמירה
function newSong(folderId) {
    editingId = null;
    newSongFolderId = folderId;
    openEditor("שיר חדש", "כתוב או הדבק את השיר. שורת אקורדים = שורה שיש בה רק אקורדים, מעל שורת המילים.", "", "");
}
document.getElementById("addSongBtn")?.addEventListener("click", () => newSong("root"));

function saveNewSong() {
    const title = editTitleInput.value.trim();
    const content = editorContent().replace(/\s+$/, "");
    if (!title) { showToast("כתוב שם לשיר"); editTitleInput.focus(); return; }
    if (!content) { showToast("כתוב או הדבק את מילות השיר"); editContentInput.focus(); return; }
    const song = { id: newSongId(), type: "file", title, source: "הוספה ידנית", content, transpose: 0 };
    const finish = (lang, folderId) => {
        const info = findParentAndNode(libs[lang], folderId);
        const folder = info && info.node.type === "folder" ? info.node : libs[lang];
        folder.children.push(song);
        folder.isExpanded = true;
        editModal.classList.add("hidden");
        setDraft(null);
        saveLibrary();
        if (libSearchInput.value) renderLibSearch();
        if (lang !== activeLang) switchLibrary(lang, true);
        openLibrarySong(song);
        if (!isReadOnlyOffline()) showToast("✅ השיר נוסף לספרייה");
    };
    if (newSongFolderId !== "root") { finish(activeLang, newSongFolderId); return; }
    const lang = songLang(song);
    if (!libs[lang].children.some(c => c.type === "folder")) { finish(lang, "root"); return; }
    // חלון העריכה נשאר פתוח מתחת, כדי שביטול הבחירה לא ימחק את מה שנכתב
    openFolderPicker("לאיזו תיקייה לשמור?", libs[lang],
        { rootLabel: "📚 " + (lang === "he" ? "הספרייה העברית" : "הספרייה האנגלית") + " (בלי תיקייה)" },
        folder => finish(lang, folder.id));
}

function editSong(id) {
    const node = findLibNode(id);
    if (!node) return;
    editingId = id;
    newSongFolderId = null;
    openEditor("עריכת שיר", "הטקסט המקורי (לפני שינוי טון). שורת אקורדים = שורה שיש בה רק אקורדים.",
        node.title || "", node.content || "");
}
document.getElementById("editSongBtn").addEventListener("click", () => { if (currentLibNodeId) editSong(currentLibNodeId); });
document.getElementById("editCancelBtn").addEventListener("click", () => { setDraft(null); editModal.classList.add("hidden"); });
document.getElementById("editSaveBtn").addEventListener("click", () => {
    if (newSongFolderId !== null) { saveNewSong(); return; }
    const node = editingId && findLibNode(editingId);
    editModal.classList.add("hidden");
    setDraft(null);
    if (!node) return;
    node.title = editTitleInput.value.trim() || node.title;
    node.content = editorContent().replace(/\s+$/, "");
    saveLibrary();
    if (!isReadOnlyOffline()) showToast("✅ השיר נשמר");
    // השיר פתוח עכשיו: מציגים את הגרסה הערוכה (ושומרים על הטון שנבחר)
    if (currentSongData && currentLibNodeId === node.id) {
        currentSongData.title = node.title;
        currentSongData.content = node.content;
        displayCurrentSong();
        updateSaveChangesBtn();
    }
    if (libSearchInput.value) renderLibSearch();
});

// ===== גיבוי לקובץ (PDF או Word) ושחזור =====
// השרת בונה את הקובץ: כותרת לכל ספרייה ותיקייה, כל שיר בעמוד משלו (עם הטון השמור).
// נתוני הספרייה נשמרים בתוך הקובץ כדי ש"שחזור מגיבוי" יוכל לקרוא אותו
const exportModal = document.getElementById("exportModal");

function exportLines(song) {
    const text = song.transpose ? transposeText(song.content || "", song.transpose) : (song.content || "");
    return text.split("\n").map(line => isChordLine(line)
        ? { text: line.replace(/(\S)(\s*)$/, "$1‎$2"), chord: true }  // כמו במסך: "#" בסוף שורה נשאר צמוד לאקורד
        : { text: line, chord: false });
}

function exportItems(node) {
    return (node.children || []).map(c => c.type === "folder"
        ? { type: "folder", name: c.name || "", children: exportItems(c) }
        : { type: "song", title: c.title || "", rtl: /[֐-׿]/.test(c.content || ""), lines: exportLines(c) });
}

async function exportBackup(format) {
    exportModal.classList.add("hidden");
    const data = window.getLibrariesForCloud();
    const songs = countSongs(data.he) + countSongs(data.en);
    if (!songs) { showToast("אין עדיין שירים לגבות"); return; }
    const doc = {
        format, title: "Shiron",
        libraries: [{ name: "הספרייה העברית", items: exportItems(data.he) }, { name: "הספרייה האנגלית", items: exportItems(data.en) }],
        backup: { app: "Shiron", kind: "backup", version: 1, exportedAt: new Date().toISOString(), he: data.he, en: data.en }
    };
    showToast("⏳ מכין את קובץ הגיבוי (" + songs + " שירים)...");
    try {
        const res = await fetch(SCRAPER_URL + "/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
        if (!res.ok) { let m = ""; try { m = (await res.json()).error; } catch (e) {} throw new Error(m || ("שגיאה " + res.status)); }
        const blob = await res.blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "Shiron-backup-" + new Date().toISOString().slice(0, 10) + (format === "docx" ? ".docx" : ".pdf");
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        showToast("💾 קובץ הגיבוי ירד (" + songs + " שירים)");
        lsSet("lastBackupAt", Date.now());
    } catch (err) {
        showToast(navigator.onLine === false ? "📴 צריך אינטרנט כדי ליצור קובץ גיבוי" : "❌ לא הצלחתי ליצור את הקובץ: " + err.message);
    }
}

document.getElementById("exportBackupBtn").addEventListener("click", () => {
    accountPanel.classList.add("hidden");
    exportModal.classList.remove("hidden");
});
document.getElementById("exportPdfBtn").addEventListener("click", () => exportBackup("pdf"));
document.getElementById("exportDocxBtn").addEventListener("click", () => exportBackup("docx"));
document.getElementById("exportCancelBtn").addEventListener("click", () => exportModal.classList.add("hidden"));

// ===== תזכורת לגיבוי: חודש בלי גיבוי לקובץ -> שואלים בעדינות. "אחר כך" = שוב בעוד שבוע =====
// (במכשיר שעוד לא גובה ממנו מתחילים לספור מהפעם הראשונה שהגרסה הזאת נפתחה)
const BACKUP_EVERY_MS = 30 * 864e5, BACKUP_ASK_AGAIN_MS = 7 * 864e5;
const backupRemindModal = document.getElementById("backupRemindModal");
function lsNum(k) { try { return Number(localStorage.getItem(k)) || 0; } catch (e) { return 0; } }
function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }

function maybeRemindBackup() {
    const now = Date.now();
    const last = lsNum("lastBackupAt");
    const from = last || lsNum("backupCountFrom");
    if (!from) { lsSet("backupCountFrom", now); return; }
    if (now - from < BACKUP_EVERY_MS || now - lsNum("backupRemindedAt") < BACKUP_ASK_AGAIN_MS) return;
    if (navigator.onLine === false || isReadOnlyOffline()) return; // הקובץ נבנה בשרת, צריך אינטרנט
    const data = window.getLibrariesForCloud();
    if (!(countSongs(data.he) + countSongs(data.en))) return;
    // חלון אחר פתוח (עריכה, בחירת תיקייה...), או שעוד לא נגעו באפליקציה ("חזור" לא היה סוגר את החלון) -> שוב בעוד דקה
    if ((navigator.userActivation && !navigator.userActivation.hasBeenActive) || document.querySelector(".modal-overlay:not(.hidden)")) { setTimeout(maybeRemindBackup, 60000); return; }
    lsSet("backupRemindedAt", now);
    document.getElementById("backupRemindText").innerText = (last
        ? "הגיבוי האחרון לקובץ היה ב-" + new Date(last).toLocaleDateString("he-IL") + "."
        : "עוד לא גיבית את השירים לקובץ מהמכשיר הזה.") + " כדאי לשמור עותק עדכני בטלפון, למקרה הצורך.";
    backupRemindModal.classList.remove("hidden");
}
document.getElementById("backupRemindYes").addEventListener("click", () => {
    backupRemindModal.classList.add("hidden");
    exportModal.classList.remove("hidden");
});
document.getElementById("backupRemindLater").addEventListener("click", () => backupRemindModal.classList.add("hidden"));
setTimeout(maybeRemindBackup, 8000); // אחרי שהספרייה נטענה מהענן

// קורא את נתוני השחזור מקובץ גיבוי: PDF / Word שנוצרו באפליקציה, או קובץ JSON ישן
const BACKUP_BEGIN = "SHIRON-BACKUP-V1:", BACKUP_END = ":END-SHIRON-BACKUP";

function backupFromMarker(text) {
    const i = text.indexOf(BACKUP_BEGIN);
    if (i < 0) return null;
    const j = text.indexOf(BACKUP_END, i);
    if (j < 0) return null;
    const bin = atob(text.slice(i + BACKUP_BEGIN.length, j));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
}

// קובץ Word הוא zip: מוצאים בו את word/document.xml ופותחים אותו (גם אם נשמר מחדש ב-Word)
async function docxDocumentXml(buf) {
    const v = new DataView(buf);
    let end = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
        if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) return null;
    let p = v.getUint32(end + 16, true);
    const count = v.getUint16(end + 10, true);
    for (let n = 0; n < count; n++) {
        const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
        const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
        const local = v.getUint32(p + 42, true);
        const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
        if (name === "word/document.xml") {
            const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
            const data = new Uint8Array(buf, start, size);
            if (method === 0) return new TextDecoder().decode(data);
            const out = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
            return await out.text();
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
    return null;
}

async function readBackupFile(file) {
    const buf = await file.arrayBuffer();
    const head = new TextDecoder("latin1").decode(new Uint8Array(buf, 0, Math.min(8, buf.byteLength)));
    if (head.startsWith("PK")) { const xml = await docxDocumentXml(buf); return xml ? backupFromMarker(xml) : null; }
    const text = new TextDecoder("latin1").decode(new Uint8Array(buf));
    if (head.startsWith("%PDF")) return backupFromMarker(text);
    try { return JSON.parse(new TextDecoder().decode(new Uint8Array(buf))); } catch (e) { return null; }
}

const importBackupInput = document.getElementById("importBackupInput");
document.getElementById("importBackupBtn").addEventListener("click", () => {
    if (isReadOnlyOffline()) { showToast("📴 במצב אופליין אי אפשר לשחזר. התחבר קודם"); return; }
    importBackupInput.value = "";
    importBackupInput.click();
});
importBackupInput.addEventListener("change", async () => {
    const file = importBackupInput.files && importBackupInput.files[0];
    if (!file) return;
    let b = null;
    try { b = await readBackupFile(file); } catch (e) { b = null; }
    const ok = (l) => l && Array.isArray(l.children);
    if (!b || !ok(b.he) || !ok(b.en)) { alert("הקובץ הזה לא נראה כמו גיבוי של האפליקציה"); return; }
    const fromBackup = { he: b.he, en: b.en };
    const current = window.getLibrariesForCloud();
    const before = countSongs(current.he) + countSongs(current.en);
    // מיזוג בלי בסיס: מוסיף מה שחסר, ושום דבר שקיים כרגע לא נמחק או משתנה
    const merged = window.mergeLibraries(current, fromBackup, null);
    const added = countSongs(merged.he) + countSongs(merged.en) - before;
    if (!confirm("גיבוי מ-" + (b.exportedAt ? fmtDate(b.exportedAt) : "?") + ".\n" +
        (added > 0 ? added + " שירים יתווספו לספרייה." : "כל השירים שבגיבוי כבר נמצאים בספרייה.") +
        "\nשירים שקיימים עכשיו לא יימחקו ולא ישתנו. להמשיך?")) return;
    replaceInPlace(libs.he, merged.he);
    replaceInPlace(libs.en, merged.en);
    saveLibrary();
    accountPanel.classList.add("hidden");
    showToast("✅ השחזור הושלם");
});

// התקנה כאפליקציה מכרום ("הוסף למסך הבית") ועבודה בלי אינטרנט. לא בתוך אפליקציית ה-APK
if ("serviceWorker" in navigator && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// סגירת המגירה בנייד כשבוחרים שיר
const originalDisplaySong = displayCurrentSong;
displayCurrentSong = function() {
    originalDisplaySong();
    if (window.innerWidth <= 768) {
        closeMobileDrawer();
    }
};

// ===== כפתור "חזור" של הטלפון =====
// כל דבר שפתוח (שיר, מגירה, חלון, תפריט) הוא "שכבה", ולכל שכבה פתוחה יש רשומה אחת בהיסטוריה של הדפדפן.
// "חזור" מוריד רשומה -> סוגרים את השכבה העליונה. כשאין כלום פתוח "חזור" יוצא מהאפליקציה כרגיל.
// הסדר ברשימה: מלמטה למעלה
const isPhoneLayout = () => window.innerWidth <= 768;
const drawerOpen = () => isPhoneLayout() && sidebarArea.classList.contains("open");
const boxLayer = (el, close) => ({ el, isOpen: () => !el.classList.contains("hidden"), close: close || (() => el.classList.add("hidden")) });
const NAV_LAYERS = [
    { isOpen: () => !homeShown, close: goHome },
    { el: sidebarArea, isOpen: drawerOpen, close: closeMobileDrawer },
    { isOpen: () => sortMode && (!isPhoneLayout() || drawerOpen()), close: () => setSortMode(false) },
    boxLayer(accountPanel), boxLayer(offlineModal), boxLayer(colorModal), boxLayer(capoModal),
    boxLayer(exportModal), boxLayer(backupRemindModal),
    boxLayer(editModal), // הטקסט נשאר כטיוטה
    boxLayer(moveModal), boxLayer(contextMenu)
];
let navTimer = null, navGoing = null;
function navDepth() { return (history.state && history.state.shironDepth) || 0; }
function navOpenLayers() { return NAV_LAYERS.filter(l => l.isOpen()); }

// מרוכז בסוף הפעולה (סגירת מגירה + פתיחת שיר = שינוי אחד)
function scheduleNavSync() {
    clearTimeout(navTimer);
    navTimer = setTimeout(syncNav, 0);
}
function syncNav() {
    if (navGoing) return; // ממתינים לסיום החזרה הקודמת, ואז מסנכרנים שוב
    const want = navOpenLayers().length, have = navDepth();
    for (let i = have + 1; i <= want; i++) history.pushState({ shironDepth: i }, "");
    if (want < have) { // נסגר מכפתור באפליקציה: מורידים גם את הרשומה
        navGoing = setTimeout(() => { // הדפדפן לא זז (אין לאן): מתקנים את הרשומה הנוכחית
            navGoing = null;
            history.replaceState({ shironDepth: navOpenLayers().length }, "");
        }, 1500);
        history.go(want - have);
    }
}
window.addEventListener("popstate", () => {
    if (navGoing) {
        clearTimeout(navGoing);
        navGoing = null;
    } else {
        const open = navOpenLayers();
        while (open.length > navDepth()) open.pop().close();
    }
    scheduleNavSync();
});
window.addEventListener("resize", scheduleNavSync); // סיבוב הטלפון: המגירה הופכת לסרגל קבוע ולהפך
const navObserver = new MutationObserver(scheduleNavSync);
NAV_LAYERS.forEach(l => { if (l.el) navObserver.observe(l.el, { attributes: true, attributeFilter: ["class"] }); });
scheduleNavSync();
