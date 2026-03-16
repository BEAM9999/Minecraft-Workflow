(() => {
  "use strict";

  const CONTAINER_EXT = new Set(["zip", "mcaddon", "mcpack", "mcworld", "7z", "rar"]);
  const MINECRAFT_EXT = new Set(["mcaddon", "mcpack", "mcworld"]);

  const refs = {
    dropScreen: document.getElementById("dropScreen"),
    workScreen: document.getElementById("workScreen"),
    dropZone: document.getElementById("dropZone"),
    pickFilesBtn: document.getElementById("pickFilesBtn"),
    pickFolderBtn: document.getElementById("pickFolderBtn"),
    clearBtn: document.getElementById("clearBtn"),
    addFilesBtn2: document.getElementById("addFilesBtn2"),
    addFolderBtn2: document.getElementById("addFolderBtn2"),
    startOverBtn: document.getElementById("startOverBtn"),
    fileInput: document.getElementById("fileInput"),
    folderInput: document.getElementById("folderInput"),
    intakeHint: document.getElementById("intakeHint"),
    analyzeHint: document.getElementById("analyzeHint"),
    totalFiles: document.getElementById("totalFiles"),
    totalFolders: document.getElementById("totalFolders"),
    totalSize: document.getElementById("totalSize"),
    mainTypes: document.getElementById("mainTypes"),
    fileTableBody: document.getElementById("fileTableBody"),
    outputName: document.getElementById("outputName"),
    targetExt: document.getElementById("targetExt"),
    customExtWrap: document.getElementById("customExtWrap"),
    customExtInput: document.getElementById("customExtInput"),
    minecraftMode: document.getElementById("minecraftMode"),
    ruleHint: document.getElementById("ruleHint"),
    convertBtn: document.getElementById("convertBtn"),
    progressWrap: document.getElementById("progressWrap"),
    progressBar: document.getElementById("progressBar"),
    progressText: document.getElementById("progressText"),
    convertLog: document.getElementById("convertLog"),
    downloadBtn: document.getElementById("downloadBtn")
  };

  const state = {
    records: [],
    outputFile: null,
    lastMode: "",
    lastTargetExt: ""
  };

  init();

  function init() {
    bindEvents();
    renderAll();
    setLog("พร้อมทำงาน: ลากไฟล์หรือโฟลเดอร์มาวางได้เลย", "ok");
  }

  function bindEvents() {
    refs.pickFilesBtn.addEventListener("click", () => refs.fileInput.click());
    refs.pickFolderBtn.addEventListener("click", () => refs.folderInput.click());
    refs.addFilesBtn2.addEventListener("click", () => refs.fileInput.click());
    refs.addFolderBtn2.addEventListener("click", () => refs.folderInput.click());

    refs.clearBtn.addEventListener("click", resetAll);
    refs.startOverBtn.addEventListener("click", resetAll);

    refs.fileInput.addEventListener("change", async (event) => {
      const picked = fileListToEntries(event.target.files);
      await ingestEntries(picked, "เลือกไฟล์");
      refs.fileInput.value = "";
    });

    refs.folderInput.addEventListener("change", async (event) => {
      const picked = fileListToEntries(event.target.files);
      await ingestEntries(picked, "เลือกโฟลเดอร์");
      refs.folderInput.value = "";
    });

    refs.targetExt.addEventListener("change", () => {
      refs.customExtWrap.classList.toggle("hidden", refs.targetExt.value !== "custom");
      updateRuleHint();
    });

    refs.customExtInput.addEventListener("input", updateRuleHint);
    refs.minecraftMode.addEventListener("change", updateRuleHint);
    refs.convertBtn.addEventListener("click", startConvert);

    refs.downloadBtn.addEventListener("click", () => {
      if (!state.outputFile) return;
      downloadFile(state.outputFile);
    });

    refs.dropZone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        refs.fileInput.click();
      }
    });

    const dragEvents = ["dragenter", "dragover"];
    const leaveEvents = ["dragleave", "drop"];

    dragEvents.forEach((eventName) => {
      refs.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
        refs.dropZone.classList.add("is-over");
      });
    });

    leaveEvents.forEach((eventName) => {
      refs.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
        refs.dropZone.classList.remove("is-over");
      });
    });

    refs.dropZone.addEventListener("drop", async (event) => {
      const entries = await extractDropEntries(event);
      await ingestEntries(entries, "ลากวาง");
    });
  }

  async function extractDropEntries(event) {
    const dt = event.dataTransfer;
    if (!dt) return [];

    const items = Array.from(dt.items || []);
    if (items.length > 0) {
      const settled = await Promise.all(
        items.map((item, index) => extractFromDataTransferItem(item, index))
      );
      const all = settled.flat();
      if (all.length > 0) return all;
    }

    return fileListToEntries(dt.files);
  }

  async function extractFromDataTransferItem(item, index) {
    if (!item || item.kind !== "file") return [];

    const fromHandle = await extractUsingFileSystemHandle(item);
    if (fromHandle.length > 0) return fromHandle;

    const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
    if (entry) {
      const fromEntry = await walkFileTree(entry, "");
      if (fromEntry.length > 0) return fromEntry;
    }

    const file = item.getAsFile();
    if (!file) return [];
    const fallbackName = file.name && file.name.trim() ? file.name : `dropped-file-${index + 1}`;
    return [{ file, relativePath: fallbackName }];
  }

  async function extractUsingFileSystemHandle(item) {
    if (typeof item.getAsFileSystemHandle !== "function") return [];

    try {
      const handle = await item.getAsFileSystemHandle();
      if (!handle) return [];
      return walkHandleTree(handle, "");
    } catch (_err) {
      return [];
    }
  }

  async function walkHandleTree(handle, parentPath) {
    if (!handle) return [];

    if (handle.kind === "file") {
      try {
        const file = await handle.getFile();
        if (!file) return [];
        const fileName = file.name && file.name.trim() ? file.name : handle.name || "file";
        const relativePath = parentPath ? `${parentPath}/${fileName}` : fileName;
        return [{ file, relativePath }];
      } catch (_err) {
        return [];
      }
    }

    if (handle.kind === "directory") {
      const currentPath = parentPath ? `${parentPath}/${handle.name}` : handle.name;
      const nested = [];

      if (typeof handle.values === "function") {
        for await (const childHandle of handle.values()) {
          const chunk = await walkHandleTree(childHandle, currentPath);
          nested.push(...chunk);
        }
        return nested;
      }

      if (typeof handle.entries === "function") {
        for await (const [, childHandle] of handle.entries()) {
          const chunk = await walkHandleTree(childHandle, currentPath);
          nested.push(...chunk);
        }
      }

      return nested;
    }

    return [];
  }

  async function walkFileTree(entry, parentPath) {
    if (!entry) return [];

    if (entry.isFile) {
      const file = await getFileFromEntry(entry);
      if (!file) return [];
      const rawPath = parentPath ? `${parentPath}/${file.name}` : file.name;
      return [{ file, relativePath: rawPath }];
    }

    if (entry.isDirectory) {
      const currentPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
      const reader = entry.createReader();
      const children = await readAllDirectoryEntries(reader);
      const nested = [];
      for (const child of children) {
        const chunk = await walkFileTree(child, currentPath);
        nested.push(...chunk);
      }
      return nested;
    }

    return [];
  }

  function getFileFromEntry(entry) {
    return new Promise((resolve) => {
      try {
        entry.file((file) => resolve(file), () => resolve(null));
      } catch (_err) {
        resolve(null);
      }
    });
  }

  function readAllDirectoryEntries(reader) {
    return new Promise((resolve) => {
      const all = [];

      const readBatch = () => {
        reader.readEntries(
          (entries) => {
            if (!entries || entries.length === 0) {
              resolve(all);
              return;
            }
            all.push(...entries);
            readBatch();
          },
          () => resolve(all)
        );
      };

      readBatch();
    });
  }

  function fileListToEntries(fileList) {
    return Array.from(fileList || []).map((file) => ({
      file,
      relativePath: file.webkitRelativePath || file.name
    }));
  }

  async function ingestEntries(entries, sourceLabel) {
    const prepared = (entries || [])
      .filter((entry) => entry && entry.file instanceof File)
      .map((entry) => ({
        file: entry.file,
        relativePath: normalizePath(entry.relativePath || entry.file.webkitRelativePath || entry.file.name, entry.file.name)
      }));

    if (prepared.length === 0) {
      setLog("ไม่พบไฟล์ที่นำเข้าได้จากรายการที่เลือก", "warn");
      return;
    }

    appendRecords(prepared);
    renderAll();
    showWorkScreen();

    const summary = calculateSummary();
    refs.intakeHint.textContent = `รับข้อมูลล่าสุดจาก ${sourceLabel}: รวม ${summary.totalFiles.toLocaleString("th-TH")} ไฟล์`;
    setLog(`นำเข้าจาก ${sourceLabel} สำเร็จ: +${prepared.length.toLocaleString("th-TH")} ไฟล์`, "ok");
  }

  function appendRecords(entries) {
    const usedPaths = new Set(state.records.map((record) => record.relativePath.toLowerCase()));

    for (const entry of entries) {
      const uniquePath = ensureUniquePath(entry.relativePath, usedPaths);
      usedPaths.add(uniquePath.toLowerCase());

      state.records.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file: entry.file,
        relativePath: uniquePath,
        ext: getExtension(uniquePath),
        size: Number(entry.file.size || 0),
        type: entry.file.type || "application/octet-stream"
      });
    }

    state.records.sort((a, b) => a.relativePath.localeCompare(b.relativePath, "th"));
    if (!refs.outputName.value.trim()) {
      refs.outputName.value = suggestOutputName();
    }
  }

  function ensureUniquePath(path, usedPaths) {
    if (!usedPaths.has(path.toLowerCase())) return path;

    const slashIndex = path.lastIndexOf("/");
    const directory = slashIndex >= 0 ? path.slice(0, slashIndex) : "";
    const filename = slashIndex >= 0 ? path.slice(slashIndex + 1) : path;

    const dotIndex = filename.lastIndexOf(".");
    const stem = dotIndex > 0 ? filename.slice(0, dotIndex) : filename;
    const ext = dotIndex > 0 ? filename.slice(dotIndex) : "";

    let n = 2;
    while (true) {
      const candidateName = `${stem} (${n})${ext}`;
      const candidatePath = directory ? `${directory}/${candidateName}` : candidateName;
      if (!usedPaths.has(candidatePath.toLowerCase())) {
        return candidatePath;
      }
      n += 1;
    }
  }

  function normalizePath(path, fallbackName) {
    const raw = String(path || fallbackName || "file");
    const normalized = raw
      .replace(/\\+/g, "/")
      .replace(/^\/+/, "")
      .split("/")
      .map((segment) => segment.trim())
      .filter((segment) => segment && segment !== "." && segment !== "..");

    if (normalized.length === 0) return fallbackName || "file";
    return normalized.join("/");
  }

  function getExtension(pathOrName) {
    const name = String(pathOrName || "").split("/").pop() || "";
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1) return "none";
    return name.slice(dot + 1).toLowerCase();
  }

  function calculateSummary() {
    const folders = new Set();
    const typeCounter = new Map();

    let totalBytes = 0;
    for (const record of state.records) {
      totalBytes += record.size;
      const ext = record.ext || "none";
      typeCounter.set(ext, (typeCounter.get(ext) || 0) + 1);

      const parts = record.relativePath.split("/");
      for (let i = 0; i < parts.length - 1; i += 1) {
        folders.add(parts.slice(0, i + 1).join("/"));
      }
    }

    const sortedTypes = [...typeCounter.entries()].sort((a, b) => b[1] - a[1]);

    return {
      totalFiles: state.records.length,
      totalFolders: folders.size,
      totalBytes,
      sortedTypes
    };
  }

  function renderAll() {
    const summary = calculateSummary();

    refs.totalFiles.textContent = summary.totalFiles.toLocaleString("th-TH");
    refs.totalFolders.textContent = summary.totalFolders.toLocaleString("th-TH");
    refs.totalSize.textContent = formatBytes(summary.totalBytes);

    if (summary.sortedTypes.length === 0) {
      refs.mainTypes.textContent = "-";
    } else {
      refs.mainTypes.textContent = summary.sortedTypes
        .slice(0, 4)
        .map(([ext, count]) => `${ext.toUpperCase()} (${count})`)
        .join(" | ");
    }

    renderFileTable();
    updateRuleHint();
  }

  function renderFileTable() {
    refs.fileTableBody.innerHTML = "";

    if (state.records.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 4;
      cell.textContent = "ยังไม่มีไฟล์ กรุณาลากวางหรือกดปุ่มเลือกไฟล์";
      row.appendChild(cell);
      refs.fileTableBody.appendChild(row);
      refs.analyzeHint.textContent = "ระบบจะคำนวณขนาดและโครงสร้างโดยอัตโนมัติ";
      return;
    }

    const limit = 700;
    const renderRecords = state.records.slice(0, limit);

    renderRecords.forEach((record, index) => {
      const row = document.createElement("tr");

      const c1 = document.createElement("td");
      c1.textContent = String(index + 1);

      const c2 = document.createElement("td");
      c2.className = "file-path";
      c2.title = record.relativePath;
      c2.textContent = record.relativePath;

      const c3 = document.createElement("td");
      c3.textContent = record.ext === "none" ? "-" : record.ext;

      const c4 = document.createElement("td");
      c4.textContent = formatBytes(record.size);

      row.append(c1, c2, c3, c4);
      refs.fileTableBody.appendChild(row);
    });

    if (state.records.length > limit) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 4;
      cell.textContent = `แสดง ${limit.toLocaleString("th-TH")} รายการแรกจากทั้งหมด ${state.records.length.toLocaleString("th-TH")} รายการ`;
      row.appendChild(cell);
      refs.fileTableBody.appendChild(row);
    }

    refs.analyzeHint.textContent = `วิเคราะห์แล้ว ${state.records.length.toLocaleString("th-TH")} ไฟล์`;
  }

  function updateRuleHint() {
    const targetExt = getTargetExtension({ allowEmpty: true });
    if (!targetExt) {
      refs.ruleHint.innerHTML = `<span class="status-warn">กรุณาระบุนามสกุลปลายทางก่อนเริ่มแปลง</span>`;
      return;
    }

    const mode = decideConversionMode(targetExt);
    const summary = calculateSummary();

    let modeText = "";
    if (mode === "rename-single") {
      modeText = "โหมดทำงาน: เปลี่ยนนามสกุลไฟล์เดี่ยวโดยตรง";
    } else if (mode === "rename-existing-zip") {
      modeText = "โหมดทำงาน: ใช้ไฟล์ ZIP เดิม แล้วเปลี่ยนนามสกุลเป็นไฟล์ Minecraft";
    } else {
      modeText = "โหมดทำงาน: แพ็กเป็น ZIP ก่อน แล้วค่อยเปลี่ยนนามสกุลปลายทาง";
    }

    const mcHint = refs.minecraftMode.checked
      ? "Minecraft Smart: เปิดอยู่"
      : "Minecraft Smart: ปิดอยู่";

    const riskNotes = [];
    if (["7z", "rar"].includes(targetExt)) {
      riskNotes.push("ปลายทาง .7z/.rar จะเป็นไฟล์ ZIP ที่ถูกเปลี่ยนนามสกุล ไม่ใช่การบีบอัดแบบแท้ของ 7z/rar");
    }
    if (!refs.minecraftMode.checked && MINECRAFT_EXT.has(targetExt)) {
      riskNotes.push("คุณปิดโหมด Minecraft อยู่ อาจทำให้แพ็กปลายทางเปิดเกมไม่ได้ในบางกรณี");
    }
    if (summary.totalFiles > 0 && mode === "rename-single" && summary.totalFiles > 1) {
      riskNotes.push("มีหลายไฟล์ ระบบจะบังคับแพ็กเป็นไฟล์เดียวแทน");
    }

    let html = `${modeText}<br>${mcHint}`;
    if (riskNotes.length > 0) {
      html += `<br><span class="status-warn">คำเตือน: ${riskNotes.join(" | ")}</span>`;
    }

    refs.ruleHint.innerHTML = html;
  }

  function decideConversionMode(targetExt) {
    const summary = calculateSummary();
    const isSingleFlatFile = summary.totalFiles === 1 && summary.totalFolders === 0;
    const sourceExt = isSingleFlatFile ? state.records[0].ext : "";

    if (refs.minecraftMode.checked && MINECRAFT_EXT.has(targetExt)) {
      if (isSingleFlatFile && sourceExt === "zip") {
        return "rename-existing-zip";
      }
      return "package-zip-rename";
    }

    if (summary.totalFiles > 1 || summary.totalFolders > 0) {
      return "package-zip-rename";
    }

    if (CONTAINER_EXT.has(targetExt)) {
      if (targetExt === "zip" && sourceExt === "zip") {
        return "rename-single";
      }
      if (MINECRAFT_EXT.has(targetExt) && sourceExt === "zip") {
        return "rename-existing-zip";
      }
      return "package-zip-rename";
    }

    return "rename-single";
  }

  async function startConvert() {
    if (state.records.length === 0) {
      setLog("กรุณาเพิ่มไฟล์หรือโฟลเดอร์ก่อนเริ่มแปลง", "danger");
      return;
    }

    const targetExt = getTargetExtension({ allowEmpty: false });
    if (!targetExt) {
      setLog("ไม่สามารถอ่านนามสกุลปลายทางได้", "danger");
      return;
    }

    const outputBase = sanitizeOutputBase(refs.outputName.value.trim()) || suggestOutputName();
    refs.outputName.value = outputBase;

    const mode = decideConversionMode(targetExt);
    state.lastMode = mode;
    state.lastTargetExt = targetExt;
    state.outputFile = null;

    refs.downloadBtn.classList.add("hidden");
    refs.progressWrap.classList.remove("hidden");
    updateProgress(2, "กำลังเริ่มขั้นตอนการแปลง...");

    try {
      let outputFile;

      if (mode === "rename-single" || mode === "rename-existing-zip") {
        const source = state.records[0].file;
        updateProgress(55, "กำลังเปลี่ยนนามสกุลไฟล์...");
        outputFile = new File([source], `${outputBase}.${targetExt}`, {
          type: source.type || "application/octet-stream",
          lastModified: Date.now()
        });
        updateProgress(100, "แปลงเสร็จแล้ว");
      } else {
        if (typeof JSZip === "undefined") {
          throw new Error("ไม่พบ JSZip (โหลดไลบรารีไม่สำเร็จ) กรุณารีเฟรชหน้าแล้วลองใหม่");
        }
        outputFile = await buildPackedOutput(outputBase, targetExt);
      }

      state.outputFile = outputFile;
      refs.downloadBtn.textContent = `ดาวน์โหลด ${outputFile.name}`;
      refs.downloadBtn.classList.remove("hidden");

      const msg = `เสร็จสิ้น: ${outputFile.name} | ขนาด ${formatBytes(outputFile.size)} | วิธี: ${translateMode(mode)}`;
      setLog(msg, "ok");
      downloadFile(outputFile);
    } catch (error) {
      setLog(`แปลงไม่สำเร็จ: ${error.message || String(error)}`, "danger");
    }
  }

  async function buildPackedOutput(outputBase, targetExt) {
    const zip = new JSZip();

    let index = 0;
    const total = state.records.length;
    for (const record of state.records) {
      index += 1;
      const zipPath = normalizePath(record.relativePath, record.file.name);
      zip.file(zipPath, record.file, {
        date: new Date(record.file.lastModified || Date.now())
      });

      const stagePercent = Math.max(3, Math.floor((index / Math.max(total, 1)) * 42));
      updateProgress(stagePercent, `กำลังรวบรวมไฟล์ ${index}/${total}`);
      await tinyYield();
    }

    const zipBlob = await zip.generateAsync(
      {
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 }
      },
      (meta) => {
        const progress = 45 + Math.floor(meta.percent * 0.55);
        updateProgress(progress, `กำลังบีบอัด ${meta.percent.toFixed(1)}%`);
      }
    );

    updateProgress(100, "แพ็กและเปลี่ยนนามสกุลเสร็จแล้ว");

    return new File([zipBlob], `${outputBase}.${targetExt}`, {
      type: "application/octet-stream",
      lastModified: Date.now()
    });
  }

  function translateMode(mode) {
    if (mode === "rename-single") return "เปลี่ยนนามสกุลไฟล์เดี่ยว";
    if (mode === "rename-existing-zip") return "เปลี่ยน ZIP เป็นนามสกุล Minecraft";
    return "แพ็ก ZIP ก่อน แล้วเปลี่ยนนามสกุล";
  }

  function tinyYield() {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
  }

  function downloadFile(file) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(file);

    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1800);
  }

  function getTargetExtension({ allowEmpty }) {
    let value = refs.targetExt.value;
    if (value === "custom") {
      value = refs.customExtInput.value;
    }

    value = String(value || "")
      .trim()
      .replace(/^\.+/, "")
      .toLowerCase();

    if (!value && !allowEmpty) {
      setLog("กรุณาระบุนามสกุลปลายทางให้ครบ", "danger");
      refs.customExtInput.focus();
      return "";
    }

    return value;
  }

  function sanitizeOutputBase(value) {
    return String(value || "")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120);
  }

  function suggestOutputName() {
    if (state.records.length === 1) {
      const one = state.records[0].relativePath.split("/").pop() || "output";
      const dot = one.lastIndexOf(".");
      return sanitizeOutputBase(dot > 0 ? one.slice(0, dot) : one) || "output";
    }

    const stamp = new Date();
    const y = String(stamp.getFullYear());
    const m = String(stamp.getMonth() + 1).padStart(2, "0");
    const d = String(stamp.getDate()).padStart(2, "0");
    const hh = String(stamp.getHours()).padStart(2, "0");
    const mm = String(stamp.getMinutes()).padStart(2, "0");
    return `minecraft-smart-${y}${m}${d}-${hh}${mm}`;
  }

  function updateProgress(percent, text) {
    const clamp = Math.max(0, Math.min(100, Number(percent) || 0));
    refs.progressBar.style.width = `${clamp}%`;
    refs.progressText.textContent = text;
  }

  function setLog(message, type) {
    refs.convertLog.textContent = message;
    refs.convertLog.classList.remove("status-ok", "status-warn", "status-danger");

    if (type === "danger") refs.convertLog.classList.add("status-danger");
    else if (type === "warn") refs.convertLog.classList.add("status-warn");
    else refs.convertLog.classList.add("status-ok");
  }

  function resetAll() {
    if (state.records.length > 0) {
      const ok = window.confirm("ต้องการล้างไฟล์ทั้งหมดและเริ่มใหม่หรือไม่?");
      if (!ok) return;
    }

    state.records = [];
    state.outputFile = null;
    state.lastMode = "";
    state.lastTargetExt = "";

    refs.outputName.value = "";
    refs.customExtInput.value = "";
    refs.targetExt.value = "mcaddon";
    refs.customExtWrap.classList.add("hidden");
    refs.minecraftMode.checked = true;

    refs.progressWrap.classList.add("hidden");
    refs.progressBar.style.width = "0%";
    refs.progressText.textContent = "กำลังเตรียมข้อมูล...";
    refs.downloadBtn.classList.add("hidden");

    refs.intakeHint.textContent = "ยังไม่มีข้อมูลที่นำเข้า";

    renderAll();
    showDropScreen();
    setLog("ล้างข้อมูลเรียบร้อยแล้ว", "ok");
  }

  function showWorkScreen() {
    refs.dropScreen.classList.remove("is-active");
    refs.workScreen.classList.add("is-active");
  }

  function showDropScreen() {
    refs.workScreen.classList.remove("is-active");
    refs.dropScreen.classList.add("is-active");
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex += 1;
    }
    const fixed = size >= 100 || unitIndex === 0 ? 0 : 2;
    return `${size.toFixed(fixed)} ${units[unitIndex]}`;
  }
})();
