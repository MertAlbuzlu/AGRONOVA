// LAYER C (part 2) — runs inside the real app (Electron self-check). Clicks every control, checks that each one changes
// the screen, tries race conditions, and collects console errors / warnings / unhandled rejections.
// Returns { results: [{ area, name, pass, detail }], console: [...] }. Driven by e2e/ui-e2e.mjs.
(async () => {
  const consoleMsgs = [];
  const origErr = console.error, origWarn = console.warn;
  console.error = (...a) => { consoleMsgs.push("error: " + a.map(String).join(" ").slice(0, 200)); origErr(...a); };
  console.warn = (...a) => { consoleMsgs.push("warn: " + a.map(String).join(" ").slice(0, 200)); origWarn(...a); };
  window.addEventListener("error", (e) => consoleMsgs.push("uncaught: " + e.message));
  window.addEventListener("unhandledrejection", (e) => consoleMsgs.push("unhandled rejection: " + String(e.reason?.message ?? e.reason)));

  const results = [];
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (f()) return true; } catch { /* not yet */ } await w(150); } return false; };
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const btn = (scope, text) => $$(`${scope} button`).find((b) => b.textContent.trim().includes(text));
  const setSel = (s, v) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, v); s.dispatchEvent(new Event("change", { bubbles: true })); };
  const setRange = (r, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, v); r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); };
  const fills = () => $$(".leaflet-overlay-pane path").map((p) => p.getAttribute("fill")).join();
  const check = async (area, name, fn) => {
    try { const r = await fn(); results.push({ area, name, pass: r === true || (r && r.pass === true), detail: r && typeof r === "object" ? r.detail ?? "" : r === true ? "" : String(r) }); }
    catch (e) { results.push({ area, name, pass: false, detail: "exception: " + e.message }); }
  };
  const selectProvince = async (name) => { setSel($(".ilsec select"), name); await until(() => $(".panel-head h2")?.textContent.startsWith(name || "§"), 6000); await w(400); };

  // ---------- Türkiye view ----------
  await until(() => $$(".leaflet-overlay-pane path").length >= 81, 10000);
  await check("Harita", "81 il çizildi", () => ({ pass: $$(".leaflet-overlay-pane path").length >= 81, detail: $$(".leaflet-overlay-pane path").length + " path" }));
  for (const label of ["Anlık sıcaklık", "Hissedilen", "Nem", "Su dengesi"]) {
    await check("Üst çubuk", `Katman: ${label}`, async () => {
      const before = fills(); btn(".layers", label).click(); await w(500);
      const active = $(".layers button.active")?.textContent.trim();
      return { pass: active === label && $(".legend-title").textContent.length > 0 && (label === "Anlık sıcaklık" || fills() !== before), detail: `active=${active}, legend=${$(".legend-title").textContent}` };
    });
  }
  await check("Harita", "Bugün/2050 düğmesi haritayı yeniden boyar", async () => {
    const before = fills(); btn(".fs-toggle", "2050").click(); await w(600);
    const after = fills(), legend = $(".legend-title").textContent; btn(".fs-toggle", "Bugün").click(); await w(400);
    return { pass: after !== before && /2050/.test(legend) && fills() === before, detail: legend };
  });
  await check("Harita", "Altlık: Açık lisans / Detaylı uydu", async () => {
    btn(".basemaps", "Açık lisans").click(); await w(400);
    const esriOff = !$$(".leaflet-tile-pane img").some((i) => i.src.includes("arcgisonline") && i.isConnected && i.closest(".leaflet-layer")?.style.display !== "none");
    btn(".basemaps", "Detaylı uydu").click(); await w(600);
    return { pass: esriOff && $$(".leaflet-tile-pane img").some((i) => i.src.includes("arcgisonline")), detail: "" };
  });
  await check("Üst çubuk", "Ürünler menüsü: grup seç → ürün katmanı; ✕ → önceki katman", async () => {
    $(".picker > button").click(); await w(300);
    btn(".picker-menu", "Tüm tahıl").click(); await w(500);
    const on = $(".picker > button").classList.contains("active") && /Tahıl/.test($(".legend-title").textContent);
    $(".pk-clear").click(); await w(400);
    return { pass: on && $(".layers button.active")?.textContent.trim() === "Su dengesi", detail: $(".layers button.active")?.textContent };
  });
  await check("Üst çubuk", "Ürünler menüsü Esc ile kapanır", async () => {
    $(".picker > button").click(); await w(250);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await w(250);
    return !$(".picker-menu");
  });
  await check("Üst çubuk", "Su, Risk & 2050 (Türkiye) aç/kapa", async () => {
    btn(".top-right", "Su, Risk").click(); await w(400); const shown = !!$("#turkiye-su");
    btn(".top-right", "Su, Risk").click(); await w(300);
    return { pass: shown && !$("#turkiye-su"), detail: "" };
  });
  await check("Üst çubuk", "Sunum (tema) anahtarı", async () => {
    const t0 = document.documentElement.dataset.theme; $(".top-right button[aria-label='Sunum modu']").click(); await w(300);
    const t1 = document.documentElement.dataset.theme; $(".top-right button[aria-label='Sunum modu']").click(); await w(200);
    return { pass: t0 !== t1 && document.documentElement.dataset.theme === t0, detail: `${t0}→${t1}` };
  });
  await check("Üst çubuk", "Ayarlar penceresi açılır/kapanır", async () => {
    $(".top-right button[aria-label='Ayarlar']").click(); await w(400);
    const open = !!$("dialog[open], .dialog, [role='dialog']");
    const close = $$("[role='dialog'] button, dialog button").find((b) => /Kapat|İptal|Vazgeç|✕/.test(b.textContent) || b.getAttribute("aria-label") === "Kapat");
    close?.click(); await w(300);
    return { pass: open && !!close, detail: close ? "" : "kapat düğmesi yok" };
  });
  await check("Üst çubuk", "Yapay zekâ çekmecesi aç/kapa", async () => {
    $(".ai-btn").click(); await w(300); const open = !!$(".assistant");
    $(".ai-btn").click(); await w(200);
    return { pass: open && !$(".assistant"), detail: "" };
  });
  await check("Türkiye", "Türkiye özetinden il seçimi", async () => {
    btn(".top-right", "Su, Risk").click(); await w(400);
    $$("#turkiye-su .rank .link")[0].click(); await until(() => $(".panel-head h2"), 5000);
    const ok = !!$(".panel-head h2"); $(".panel-head .icon-btn").click(); await w(500);
    return { pass: ok && !$(".panel-head h2"), detail: "" };
  });

  // ---------- Province view (Konya) ----------
  await selectProvince("Konya");
  await check("İl paneli", "Panel ve KPI aynı ili gösterir", () => ({ pass: $(".panel-head h2").textContent.startsWith("Konya") && !!$(".kpi-strip"), detail: $(".panel-head h2").textContent }));
  for (const tab of ["Karşılaştır", "Su, Risk", "AI Danışman"]) {
    await check("İl paneli", `Sekme: ${tab}`, async () => {
      btn(".ptabs", tab).click(); await w(300);
      const visible = $$(".ptab").filter((p) => !p.hidden);
      return { pass: visible.length === 1 && $(".ptabs button.active").textContent.includes(tab), detail: `${visible.length} görünür` };
    });
  }
  btn(".ptabs", "Karşılaştır").click(); await w(300);
  await check("Karşılaştırma", "Ürün seçimi tabloyu günceller", async () => {
    const sel = $$(".ptab:not([hidden]) select")[0], before = $(".ptab:not([hidden])").innerText;
    const opt = [...sel.options].find((o) => o.value && o.value !== sel.value); setSel(sel, opt.value); await w(500);
    return { pass: $(".ptab:not([hidden])").innerText !== before, detail: opt.textContent };
  });
  await check("Alt şerit", "Top-4 ürün kartı seçimi", async () => {
    const cards = $$(".t4"); cards[1].click(); await w(400);
    return { pass: cards[1].classList.contains("active") || $$(".t4")[1].classList.contains("active"), detail: "" };
  });
  await check("Ürün listesi", "Ürün satırı seçimi (yan panel)", async () => {
    const rows = $$(".ptab:not([hidden]) .prow"); if (!rows.length) return { pass: false, detail: "satır yok" };
    const label = rows[2].textContent.trim().slice(0, 20); rows[2].click(); await w(400);
    const now = $$(".ptab:not([hidden]) .prow").find((r) => r.textContent.trim().startsWith(label));
    return { pass: !!now && now.classList.contains("active") && now.getAttribute("aria-pressed") === "true", detail: label };
  });
  btn(".ptabs", "Su, Risk").click(); await w(300);
  for (const g of ["Tarımsal İşlemler", "Bitki Sağlığı", "Diğer Riskler"]) {
    await check("Risk", `Risk grubu: ${g}`, async () => {
      btn(".risk-groups", g).click(); await w(250);
      const kinds = $$(".risk-kinds button"); let shown = 0;
      for (const k of kinds) { k.click(); await w(150); if ($("#risk .assess, #risk .win-list, #risk .spray p")) shown++; }
      return { pass: kinds.length > 0 && shown === kinds.length, detail: `${shown}/${kinds.length} sonuç` };
    });
  }
  await check("Senaryo", "Hazır senaryolar ve 'Bugün' sıfırlama", async () => {
    btn(".presets", "Şiddetli").click(); await until(() => $(".kpi-scen"), 3000);
    const tag = !!$(".kpi-scen"); btn(".presets", "Bugün").click(); await w(600);
    return { pass: tag && !$(".kpi-scen"), detail: "" };
  });
  await check("Senaryo", "Kaydırıcılar sonuçları değiştirir", async () => {
    const r = $$("#senaryo input[type=range]"); const before = $("#senaryo").innerText;
    setRange(r[0], "3"); setRange(r[1], "-30"); await w(900);
    const changed = $("#senaryo").innerText !== before; btn(".presets", "Bugün").click(); await w(500);
    return { pass: r.length === 2 && changed, detail: `${r.length} kaydırıcı` };
  });
  btn(".ptabs", "AI Danışman").click(); await w(300);
  await check("Sulama", "Mevcut yöntem seçimi tasarrufu değiştirir", async () => {
    const sel = $("#sulama select"), before = $("#sulama .metrics3").innerText;
    setSel(sel, "salma"); await w(300); const after = $("#sulama .metrics3").innerText; setSel(sel, ""); await w(200);
    return { pass: after !== before, detail: after.replace(/\n/g, " ").slice(0, 80) };
  });
  await check("Sulama", "Yöntem kartları açılır", async () => { const d = $$("#sulama details.irr"); d[0].open = true; await w(100); return { pass: d.length === 5 && d[0].open, detail: `${d.length} kart` }; });
  await check("Otonom", "Ürün ve yöntem seçimi; uygun olmayan yöntem kapalı", async () => {
    const [crop] = $$("#agri-brain select"); setSel(crop, "wheat"); await w(400);
    const m = $$("#agri-brain select")[1]; const disabled = [...m.options].filter((o) => o.disabled).map((o) => o.value);
    return { pass: disabled.includes("damla") && !m.options[m.selectedIndex].disabled, detail: `seçili=${m.value}, kapalı=${disabled.join(",")}` };
  });
  await check("Otonom", "Çift tıklama tek döngü başlatır; grafik ve kararlar gelir", async () => {
    const run = btn("#agri-brain", "Otonom döngüyü"); run.click(); run.click(); await w(200);
    const disabledWhileRunning = btn("#agri-brain", "Döngü çalışıyor")?.disabled ?? false;
    await until(() => $(".guard"), 45000);
    const labels = $$(".chart svg text[text-anchor=middle]").length;
    return { pass: disabledWhileRunning && !!$(".guard") && $$(".guard").length === 1, detail: `grafik etiket=${labels}` };
  });
  await check("Otonom", "Grafik: etiket sayısı gün sayısının yarısı", () => {
    const labels = $$(".chart svg text[text-anchor=middle]").length, pts = ($(".chart .c-dep")?.getAttribute("d") ?? "").split(/[ML]/).filter(Boolean).length;
    return { pass: pts > 0 && labels === Math.ceil(pts / 2), detail: `nokta=${pts}, etiket=${labels}` };
  });
  await check("Otonom", "Karar onay/ret düğmeleri", async () => {
    const approve = btn(".decisions", "Onayla"); if (!approve) return { pass: true, detail: "otonomi seviyesine göre onay yok" };
    approve.click(); await w(200); return { pass: $$(".d-status").some((s) => /Plana eklendi/.test(s.textContent)), detail: "" };
  });
  await check("İlçe", "İlçe seçimi ve il geneline dönüş", async () => {
    const s = $(".ilce-sec select"); setSel(s, [...s.options].find((o) => o.textContent === "Ereğli").value);
    await until(() => /Ereğli/.test($(".panel-head h2").textContent) && /merkezine göre/.test($(".panel-head").innerText), 4000);
    const inDistrict = $(".panel-head h2").textContent; btn(".panel-head", "İl geneline dön").click(); await w(500);
    return { pass: /› Ereğli/.test(inDistrict) && $(".panel-head h2").textContent === "Konya" && $$(".leaflet-overlay-pane path[stroke-dasharray]").length > 20, detail: inDistrict };
  });

  // ---------- Assistant ----------
  await check("Asistan", "Plan sekmesi: şehir/ilçe/ürün seçimleri ve plan", async () => {
    $(".ai-btn").click(); await w(300); btn(".as-tabs", "Yetiştirme").click(); await w(300);
    const labels = $$(".assistant .as-body > label").map((l) => l.childNodes[0].textContent.trim());
    btn(".assistant", "Plan oluştur").click(); await until(() => /Toprak hazırlığı/.test($(".assistant .as-body").innerText), 40000);
    return { pass: ["Şehir", "İlçe", "Ürün listesi"].every((x) => labels.includes(x)) && /Toprak hazırlığı/.test($(".assistant .as-body").innerText), detail: labels.join(",") };
  });
  await check("Asistan", "Sohbet: boş mesaj gönderilemez; yeni sohbet ve geri", async () => {
    btn(".as-tabs", "Sor").click(); await w(300); btn(".assistant", "Yeni sohbet")?.click(); await w(300);
    const send = $(".assistant button.send"); const blocked = send.disabled;
    const back = btn(".assistant", "Geri"); back?.click(); await w(300);
    return { pass: blocked && !!back && !!btn(".assistant", "Yeni sohbet"), detail: `gönder kapalı=${blocked}` };
  });
  await check("Asistan", "Hızlı soru çipleri var", async () => { btn(".assistant", "Yeni sohbet")?.click(); await w(300); const n = $$(".assistant .quick .chip").length; btn(".assistant", "Geri")?.click(); $(".ai-btn").click(); await w(200); return { pass: n >= 3, detail: `${n} çip` }; });

  // ---------- Race: fast province switching ----------
  await check("Yarış durumu", "Hızlı il değiştirme sonunda her panel son ili gösterir", async () => {
    for (const n of ["Van", "Giresun", "İzmir", "Adana"]) { setSel($(".ilsec select"), n); await w(60); }
    await until(() => $(".panel-head h2")?.textContent === "Adana", 6000); await w(2500);
    const head = $(".panel-head h2").textContent, top4 = $(".top4 h2")?.textContent ?? "", kpi = $(".kpi-strip")?.getAttribute("aria-label") ?? "";
    return { pass: head === "Adana" && top4.startsWith("Adana") && kpi.startsWith("Adana"), detail: `panel=${head} · alt=${top4.slice(0, 20)} · kpi=${kpi.slice(0, 20)}` };
  });

  // ---------- Demo guide ----------
  await check("Demo", "8 adım ileri, son adımda Bitir; senaryo sıfırlanır", async () => {
    $(".top-right button[aria-label='Demo']").click(); await w(800);
    let steps = 1;
    while (btn(".demo-nav", "İleri")) { btn(".demo-nav", "İleri").click(); steps++; await w(steps === 5 ? 2500 : 900); }
    btn(".demo-nav", "Bitir").click(); await w(500);
    return { pass: steps === 8 && !$(".demo-bar") && !$(".kpi-scen"), detail: `${steps} adım` };
  });

  console.error = origErr; console.warn = origWarn;
  return { results, console: consoleMsgs };
})()
