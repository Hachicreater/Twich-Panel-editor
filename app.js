(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var STORE = "twitch-panel-editor-v1";
  var uploadedImage = "";  // ローカルからアップロードした画像 (data URL・プレビュー用)

  /* ---------- テーマ ---------- */
  var SUN = '<path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2v3m0-20v3M4.2 4.2l2.1 2.1m11.4 11.4 2.1 2.1M2 12h3m14 0h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>';
  var MOON = '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>';

  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    var dark = t === "dark";
    $("themeIcon").innerHTML = dark ? SUN : MOON;
    $("themeLabel").textContent = dark ? "ライト" : "ダーク";
  }
  $("themeBtn").addEventListener("click", function () {
    var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    try { localStorage.setItem(STORE + "-theme", next); } catch (e) {}
  });

  /* ---------- Markdown レンダラ ---------- */
  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function safeUrl(u) {
    u = u.trim();
    if (/^data:image\//i.test(u)) return u;
    if (/^(https?:)?\/\//i.test(u) || /^mailto:/i.test(u)) return u;
    if (/^[^:]+\.[^:]/.test(u) && !/^[a-z]+:/i.test(u)) return "https://" + u;
    return "#";
  }

  // インライン書式 (太字・斜体・取り消し線・リンク・画像・自動リンク)
  function renderInline(text) {
    var tokens = [];
    var MARK = String.fromCharCode(1);
    function stash(s) { tokens.push(s); return MARK + (tokens.length - 1) + MARK; }
    text = escapeHtml(text);
    text = text.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)/g, function (_, alt, url) {
      return stash('<img src="' + safeUrl(url) + '" alt="' + alt + '">');
    });
    text = text.replace(/\[([^\]]+)\]\(\s*([^)\s]+)\s*\)/g, function (_, txt, url) {
      return stash('<a href="' + safeUrl(url) + '" target="_blank" rel="noopener">' + txt + '</a>');
    });
    text = text.replace(/\*\*([^\*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    text = text.replace(/\*([^\*\n]+)\*/g, "<em>$1</em>");
    text = text.replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, "$1<em>$2</em>");
    text = text.replace(/(^|[\s(])((?:https?:\/\/)[^\s<)]+)/g, function (_, pre, url) {
      return pre + stash('<a href="' + safeUrl(url) + '" target="_blank" rel="noopener">' + url + '</a>');
    });
    text = text.replace(new RegExp(MARK + "(\\d+)" + MARK, "g"), function (_, i) {
      return tokens[+i];
    });
    return text;
  }

  // ブロック書式の判定パターン
  var RE_HEAD  = /^(#{1,6})\s*(\S.*)$/;   // 見出し  # 〜 ######
  var RE_UL    = /^[+\-*]\s+(.*)$/;        // 箇条書き  + / - / *
  var RE_OL    = /^\d+\.\s+(.*)$/;         // 番号付き  1.
  var RE_QUOTE = /^>/;                     // 引用  > >> >>>

  // ブロック単位でレンダリング (引用内では再帰呼び出し)
  function renderBlocks(lines) {
    var out = [], i = 0, m;
    while (i < lines.length) {
      var line = lines[i];
      if (line.trim() === "") { i++; continue; }
      if (m = RE_HEAD.exec(line)) {
        var lvl = m[1].length;
        out.push("<h" + lvl + ' class="md-h">' + renderInline(m[2]) + "</h" + lvl + ">");
        i++; continue;
      }
      if (RE_UL.test(line)) {
        var ul = [];
        while (i < lines.length && (m = RE_UL.exec(lines[i]))) {
          ul.push("<li>" + renderInline(m[1]) + "</li>"); i++;
        }
        out.push('<ul class="md-ul">' + ul.join("") + "</ul>"); continue;
      }
      if (RE_OL.test(line)) {
        var ol = [];
        while (i < lines.length && (m = RE_OL.exec(lines[i]))) {
          ol.push("<li>" + renderInline(m[1]) + "</li>"); i++;
        }
        out.push('<ol class="md-ol">' + ol.join("") + "</ol>"); continue;
      }
      if (RE_QUOTE.test(line)) {
        var q = [];
        while (i < lines.length && RE_QUOTE.test(lines[i])) {
          q.push(lines[i].replace(/^>[ 　]?/, "")); i++;
        }
        out.push('<blockquote class="md-quote">' + renderBlocks(q) + "</blockquote>");
        continue;
      }
      var p = [];
      while (i < lines.length && lines[i].trim() !== "" &&
             !RE_HEAD.test(lines[i]) && !RE_UL.test(lines[i]) &&
             !RE_OL.test(lines[i]) && !RE_QUOTE.test(lines[i])) {
        p.push(renderInline(lines[i])); i++;
      }
      out.push('<p class="md-p">' + p.join("<br>") + "</p>");
    }
    return out.join("");
  }

  function renderTwitchMarkdown(src) {
    if (!src) return "";
    return renderBlocks(src.split("\n"));
  }

  /* ---------- プレビュー更新 ---------- */
  var els = {
    img: $("imgUrl"), title: $("title"), link: $("linkUrl"), desc: $("desc")
  };
  function render() {
    var imgUrl = uploadedImage || els.img.value.trim();
    var title = els.title.value.trim();
    var linkUrl = els.link.value.trim();
    var desc = els.desc.value;

    var wrap = $("pvImgWrap");
    if (imgUrl) {
      $("pvImg").src = safeUrl(imgUrl);
      wrap.style.display = "block";
      if (linkUrl) { wrap.href = safeUrl(linkUrl); wrap.style.cursor = "pointer"; }
      else { wrap.removeAttribute("href"); wrap.style.cursor = "default"; }
    } else {
      wrap.style.display = "none";
    }

    var t = $("pvTitle");
    if (title) { t.textContent = title; t.style.display = "block"; }
    else { t.style.display = "none"; }

    var d = $("pvDesc");
    if (desc.trim()) d.innerHTML = renderTwitchMarkdown(desc);
    else d.innerHTML = '<span class="panel-empty">説明文がここに表示されます</span>';

    var c = $("counter");
    var n = desc.length;
    c.textContent = n + " 文字";
    c.classList.toggle("over", n > 1000);

    save();
  }

  /* ---------- 保存・復元 ---------- */
  function save() {
    var data = {
      img: els.img.value, title: els.title.value,
      link: els.link.value, desc: els.desc.value, upload: uploadedImage
    };
    try {
      localStorage.setItem(STORE, JSON.stringify(data));
    } catch (e) {
      try {
        data.upload = "";
        localStorage.setItem(STORE, JSON.stringify(data));
      } catch (e2) {}
    }
  }
  function load() {
    var t = "dark";
    try { t = localStorage.getItem(STORE + "-theme") || "dark"; } catch (e) { t = "dark"; }
    applyTheme(t);
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var d = JSON.parse(raw);
        els.img.value = d.img || "";
        els.title.value = d.title || "";
        els.link.value = d.link || "";
        els.desc.value = d.desc || "";
        uploadedImage = d.upload || "";
        if (uploadedImage) showUploadStatus("保存された画像");
      }
    } catch (e) {}
  }

  /* ---------- ツールバー ---------- */
  function wrapSelection(before, after, placeholder) {
    var ta = els.desc;
    var s = ta.selectionStart, e = ta.selectionEnd;
    var sel = ta.value.slice(s, e) || placeholder;
    ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
    ta.focus();
    ta.selectionStart = s + before.length;
    ta.selectionEnd = s + before.length + sel.length;
    render();
  }
  function insertAtCursor(text) {
    var ta = els.desc;
    var s = ta.selectionStart;
    ta.value = ta.value.slice(0, s) + text + ta.value.slice(ta.selectionEnd);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = s + text.length;
    render();
  }
  // 行頭にプレフィックスを付与 (見出し・リスト・引用用。複数行選択時は各行に付与)
  function prefixLine(prefix) {
    var ta = els.desc;
    var s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
    var from = v.lastIndexOf("\n", s - 1) + 1;
    var to = v.indexOf("\n", e);
    if (to === -1) to = v.length;
    var prefixed = v.slice(from, to).split("\n").map(function (ln) {
      return prefix + ln;
    }).join("\n");
    ta.value = v.slice(0, from) + prefixed + v.slice(to);
    ta.focus();
    ta.selectionStart = from;
    ta.selectionEnd = from + prefixed.length;
    render();
  }
  $("toolbar").addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (!b) return;
    var pal = b.getAttribute("data-palette");
    if (pal) {
      var openEl = $(pal === "emoji" ? "paletteEmoji" : "paletteSymbol");
      var otherEl = $(pal === "emoji" ? "paletteSymbol" : "paletteEmoji");
      otherEl.classList.remove("open");
      openEl.classList.toggle("open");
      return;
    }
    var md = b.getAttribute("data-md");
    if (md === "heading") prefixLine("### ");
    else if (md === "bold") wrapSelection("**", "**", "太字");
    else if (md === "italic") wrapSelection("*", "*", "斜体");
    else if (md === "bolditalic") wrapSelection("**_", "_**", "太字斜体");
    else if (md === "strike") wrapSelection("~~", "~~", "取り消し線");
    else if (md === "ul") prefixLine("- ");
    else if (md === "ol") prefixLine("1. ");
    else if (md === "quote") prefixLine("> ");
    else if (md === "link") wrapSelection("[", "](https://example.com)", "リンク文字");
    else if (md === "image") wrapSelection("![", "](https://example.com/image.png)", "alt");
    else if (md === "separator") insertAtCursor("\n━━━━━━━━━━━━━━\n");
  });

  /* ---------- 絵文字・記号パレット ---------- */
  var EMOJI = ["🎮","🕹️","🎧","🎤","📺","🔴","▶️","⏰","📅","🗓️","🔔","📢",
    "⭐","🌟","✨","🔥","💥","❤️","🧡","💛","💚","💙","💜","🤍",
    "🎉","🎊","🎁","🏆","👑","✅","☑️","⚠️","❗","❓","💬","📝",
    "🐦","📷","📹","🎬","☕","🍀","🙏","👍","🙌","😊","😂","🥳"];
  var SYMBOL = ["▼","▲","▶","◀","►","◄","▷","◁","★","☆","◆","◇",
    "■","□","●","○","♪","♫","♬","♥","※","・","‣","✔","✓","✦","✧",
    "➤","➥","»","«","≫","≪","─","━","═","【","】","『","』","「","」","〔","〕"];
  function buildPalette(id, chars) {
    var c = $(id);
    chars.forEach(function (ch) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = ch;
      btn.addEventListener("click", function () { insertAtCursor(ch); });
      c.appendChild(btn);
    });
  }
  buildPalette("paletteEmoji", EMOJI);
  buildPalette("paletteSymbol", SYMBOL);

  /* ---------- 画像アップロード ---------- */
  function showUploadStatus(name) {
    var s = $("uploadStatus");
    if (uploadedImage) {
      $("uploadName").textContent = "📎 " + (name || "アップロード画像") + "（プレビュー用）";
      s.style.display = "flex";
    } else {
      s.style.display = "none";
    }
  }
  $("uploadBtn").addEventListener("click", function () { $("fileInput").click(); });
  $("fileInput").addEventListener("change", function (ev) {
    var f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast("画像ファイルを選択してください"); return; }
    var reader = new FileReader();
    reader.onload = function () {
      uploadedImage = reader.result;
      showUploadStatus(f.name);
      render();
      toast("画像を読み込みました（プレビュー用）");
    };
    reader.onerror = function () { toast("画像の読み込みに失敗しました"); };
    reader.readAsDataURL(f);
  });
  $("uploadClear").addEventListener("click", function () {
    uploadedImage = "";
    showUploadStatus("");
    render();
  });
  // URL を手入力したらアップロード画像を解除
  els.img.addEventListener("input", function () {
    if (uploadedImage && els.img.value.trim()) {
      uploadedImage = "";
      showUploadStatus("");
    }
  });

  /* ---------- ボタン ---------- */
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 1800);
  }
  $("copyBtn").addEventListener("click", function () {
    var txt = els.desc.value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(
        function () { toast("説明文をコピーしました"); },
        function () { toast("コピーに失敗しました"); }
      );
    } else {
      els.desc.select(); document.execCommand("copy");
      toast("説明文をコピーしました");
    }
  });
  $("sampleBtn").addEventListener("click", function () {
    els.img.value = "https://i.imgur.com/7r4S4XR.jpeg";
    els.title.value = "About Me";
    els.link.value = "https://www.twitch.tv/";
    els.desc.value = "# はじめまして！\n" +
      "**〇〇** です。ゲーム配信をのんびり楽しんでいます。\n\n" +
      "## プレイしているゲーム\n" +
      "- 主に *FPS・アクションゲーム*\n" +
      "- 新作もどんどん遊びます\n\n" +
      "## 配信スケジュール\n" +
      "1. 平日 21時ごろ〜\n" +
      "2. 土日は不定期\n\n" +
      "> 初見さん・初心者さんも大歓迎です！\n" +
      "> ゆるっと一緒に楽しみましょう。\n\n" +
      "[▶ フォローはこちら](https://www.twitch.tv/)";
    uploadedImage = "";
    showUploadStatus("");
    render();
    toast("サンプルを挿入しました");
  });
  $("clearBtn").addEventListener("click", function () {
    if (!confirm("入力内容をすべて消去しますか？")) return;
    els.img.value = els.title.value = els.link.value = els.desc.value = "";
    uploadedImage = "";
    showUploadStatus("");
    render();
    toast("クリアしました");
  });

  /* ---------- 初期化 ---------- */
  ["img", "title", "link", "desc"].forEach(function (k) {
    els[k].addEventListener("input", render);
  });
  load();
  render();
})();
