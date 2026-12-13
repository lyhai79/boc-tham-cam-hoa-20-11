import { createClient } from "@supabase/supabase-js";
import "./style.css";

// Điền URL và anon key của dự án Supabase vào file .env (xem README).
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

const classes = [
  "6A","6B","6C","6D","6E","6G","6H","6I","6K",
  "7A","7B","7C","7D","7E","7G","7H",
  "8A","8B","8C","8D","8E","8G",
  "9A","9B","9C","9D","9E","9G"
];

const $ = (id) => document.getElementById(id);
let supabase = null;
let draws = [];
let isAdmin = false;
let isLocked = false;
let realtimeChannel = null;
// Dữ liệu riêng của hội thi trò chơi dân gian 18/12
let draws18 = [];
let isLocked18 = true;
let isAdmin18 = false;
function message(text, kind = "") {
  $("message").textContent = text;
  $("message").className = `message ${kind}`;
}
function showSetupError(text) {
  $("setup-warning").textContent = text;
  $("setup-warning").classList.remove("hidden");
  $("draw-button").disabled = true;
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
}
function updateSelect() {
  const used = new Set(draws.map(d => d.class_name));
  const current = $("class-select").value;
  $("class-select").innerHTML = '<option value="">-- Chọn lớp của bạn --</option>' +
    classes.map(c => `<option value="${c}" ${used.has(c) ? "disabled" : ""}>Lớp ${c}${used.has(c) ? " — đã bốc thăm" : ""}</option>`).join("");
  if (current && !used.has(current)) $("class-select").value = current;
  $("draw-button").disabled = isLocked || draws.length >= 28 || !supabase;
}
function render() {
  const sorted = [...draws].sort((a,b) => a.draw_number - b.draw_number);
  const count = sorted.length;
  $("drawn-count").textContent = count;
  $("remaining-count").textContent = 28 - count;
  $("progress-text").textContent = `${Math.round(count / 28 * 100)}%`;
  $("progress-bar").style.width = `${count / 28 * 100}%`;
  $("results-body").innerHTML = sorted.length ? sorted.map(d => `
    <tr>
      <td><b>${String(d.draw_number).padStart(2,"0")}</b></td>
      <td><b>${escapeHtml(d.class_name)}</b></td>
      <td><span class="status-done">Đã bốc thăm</span></td>
      <td>${d.created_at ? new Date(d.created_at).toLocaleString("vi-VN") : "—"}</td>
    </tr>`).join("") : '<tr><td colspan="4" class="empty">Chưa có lớp nào bốc thăm.</td></tr>';
  updateSelect();
  if (isLocked) {
    $("draw-button").disabled = true;
    $("draw-button").textContent = "HỆ THỐNG ĐANG KHÓA";
  } else if (count >= 28) {
    $("draw-button").disabled = true;
    $("draw-button").textContent = "ĐÃ HOÀN THÀNH 28/28 LỚP";
  } else {
    $("draw-button").textContent = "🎟 BỐC THĂM NGAY";
  }
}
async function loadState() {
  const [{data: drawData, error: drawError}, {data: settings, error: settingsError}] = await Promise.all([
    supabase.from("draws").select("*"),
    supabase.from("app_settings").select("is_locked").eq("id", 1).single()
  ]);
  if (drawError) throw drawError;
  if (settingsError) throw settingsError;
  draws = drawData || [];
  isLocked = !!settings.is_locked;
  render();
}
function subscribeRealtime() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase.channel("public-draw-updates")
    .on("postgres_changes", {event:"*", schema:"public", table:"draws"}, async () => {
      await loadState();
    })
    .on("postgres_changes", {event:"UPDATE", schema:"public", table:"app_settings"}, async () => {
      await loadState();
    })
    .subscribe();
}
async function drawOnce() {
  const className = $("class-select").value;
  const code = $("class-code").value.trim();
  if (!className) return message("Vui lòng chọn lớp trước khi bốc thăm.", "error");
  if (!code) return message("Vui lòng nhập mã bốc thăm do Ban tổ chức cấp.", "error");
  if (draws.some(d => d.class_name === className)) return message("Lớp này đã bốc thăm. Không thể bốc thăm lần thứ hai.", "error");
  $("draw-button").disabled = true;
  $("draw-button").textContent = "ĐANG BỐC THĂM…";
  message("Hệ thống đang xác nhận và chọn số thứ tự…");
  const {data, error} = await supabase.rpc("draw_once", {
    p_class_name: className,
    p_access_code: code
  });
  $("class-code").value = "";
  if (error) {
    message(error.message || "Không thể thực hiện bốc thăm. Vui lòng liên hệ Ban tổ chức.", "error");
    await loadState();
    return;
  }
  const result = Array.isArray(data) ? data[0] : data;
  if (!result) {
    message("Không nhận được kết quả. Vui lòng tải lại dữ liệu.", "error");
    await loadState();
    return;
  }
  $("result-class").textContent = `LỚP ${result.class_name}`;
  $("result-number").textContent = `SỐ ${String(result.draw_number).padStart(2,"0")}`;
  $("result-card").classList.remove("hidden");
  message(`Chúc mừng lớp ${result.class_name}! Kết quả đã được ghi nhận.`, "success");
  await loadState();
}
async function loginAdmin() {
  const email = $("admin-email").value.trim();
  const password = $("admin-password").value;
  const {error} = await supabase.auth.signInWithPassword({email, password});
  if (error) return message("Đăng nhập không thành công: " + error.message, "error");
  const {data: profile, error: profileError} = await supabase.from("profiles").select("role").single();
  if (profileError || profile?.role !== "admin") {
    await supabase.auth.signOut();
    return message("Tài khoản này chưa được cấp quyền quản trị.", "error");
  }
  isAdmin = true;
  await loadEventContent();
  $("admin-login").classList.add("hidden");
  $("admin-controls").classList.remove("hidden");
  message("Đăng nhập quản trị thành công.", "success");
}
async function loadEventContent() {
  const { data, error } = await supabase
    .from("app_settings")
    .select("school_name,event_title,welcome_text,event_date,draw_title,draw_note")
    .eq("id", 1)
    .single();

  if (error) {
    message("Không tải được nội dung hội thi: " + error.message, "error");
    return;
  }

  $("edit-school-name").value = data.school_name || "";
  $("edit-event-title").value = data.event_title || "";
  $("edit-welcome-text").value = data.welcome_text || "";
  $("edit-event-date").value = data.event_date || "";
  $("edit-draw-title").value = data.draw_title || "";
  $("edit-draw-note").value = data.draw_note || "";
 $("hero-school-name").textContent = data.school_name || "";
$("hero-event-title").textContent = data.event_title || "";
$("hero-welcome-text").textContent = data.welcome_text || "";
$("hero-event-date").textContent = data.event_date || "";
$("hero-draw-title").textContent = data.draw_title || "";
$("hero-draw-note").textContent = data.draw_note || "";
}

async function saveEventContent() {
  if (!isAdmin) {
    return message("Vui lòng đăng nhập quản trị.", "error");
  }

  const { error } = await supabase.rpc("admin_update_event_content", {
    p_school_name: $("edit-school-name").value.trim(),
    p_event_title: $("edit-event-title").value.trim(),
    p_welcome_text: $("edit-welcome-text").value.trim(),
    p_event_date: $("edit-event-date").value.trim(),
    p_draw_title: $("edit-draw-title").value.trim(),
    p_draw_note: $("edit-draw-note").value.trim()
  });

  if (error) {
    return message("Không lưu được nội dung: " + error.message, "error");
  }

  message("Đã lưu nội dung hội thi thành công!", "success");
 $("hero-school-name").textContent = $("edit-school-name").value.trim();
$("hero-event-title").textContent = $("edit-event-title").value.trim();
$("hero-welcome-text").textContent = $("edit-welcome-text").value.trim();
$("hero-event-date").textContent = $("edit-event-date").value.trim();
$("hero-draw-title").textContent = $("edit-draw-title").value.trim();
$("hero-draw-note").textContent = $("edit-draw-note").value.trim();
}

async function setLock() {
  const next = !isLocked;
  const {error} = await supabase.rpc("admin_set_lock", {p_locked: next});
  if (error) return message("Không thể thay đổi trạng thái: " + error.message, "error");
  message(next ? "Đã khóa hệ thống bốc thăm." : "Đã mở khóa hệ thống.", "success");
  await loadState();
  $("lock-button").textContent = isLocked ? "Mở hệ thống bốc thăm" : "Khóa hệ thống bốc thăm";
}
// ===== KHÓA/MỞ BỐC THĂM HỘI THI 18/12 =====
async function setLock18() {
  if (!isAdmin) {
    $("message-18").textContent =
      "Vui lòng đăng nhập tài khoản quản trị tại hội thi 20/11 trước.";
    return;
  }

  const next = !isLocked18;

  const { error } = await supabase.rpc(
    "admin_set_lock_2026_12_18",
    { p_locked: next }
  );

  if (error) {
    $("message-18").textContent =
      "Không thể thay đổi trạng thái: " + error.message;
    return;
  }

  await loadState18();

  $("lock-button-18").textContent = isLocked18
    ? "MỞ BỐC THĂM 18/12"
    : "KHÓA BỐC THĂM 18/12";

  $("message-18").textContent = isLocked18
    ? "Đã khóa bốc thăm hội thi 18/12."
    : "Đã mở bốc thăm hội thi 18/12.";
}
// ===== ĐẶT LẠI KẾT QUẢ HỘI THI 18/12 =====
async function resetDraws18() {
  if (!isAdmin) {
    $("message-18").textContent =
      "Vui lòng đăng nhập tài khoản quản trị tại hội thi 20/11 trước.";
    return;
  }

  const ok = confirm(
    "CẢNH BÁO: Bạn có chắc chắn muốn xóa TOÀN BỘ kết quả bốc thăm hội thi 18/12? Thao tác này không thể hoàn tác."
  );

  if (!ok) return;

  const { error } = await supabase.rpc(
    "admin_reset_draws_2026_12_18"
  );

  if (error) {
    $("message-18").textContent =
      "Không thể đặt lại kết quả: " + error.message;
    return;
  }

  $("result-card-18").classList.add("hidden");

  await loadState18();
  render18();

  $("message-18").textContent =
    "Đã xóa toàn bộ kết quả thử nghiệm hội thi 18/12. Các lớp có thể bốc thăm lại.";
}
async function resetDraws() {
  const ok = confirm("CẢNH BÁO: Bạn có chắc chắn muốn xóa toàn bộ kết quả bốc thăm của 28 lớp? Thao tác này không thể hoàn tác.");
  if (!ok) return;
  const {error} = await supabase.rpc("admin_reset_draws");
  if (error) return message("Không thể đặt lại: " + error.message, "error");
  $("result-card").classList.add("hidden");
  message("Đã đặt lại toàn bộ kết quả theo yêu cầu quản trị.", "success");
  await loadState();
}
function exportCsv() {
  const sorted = [...draws].sort((a,b) => a.draw_number - b.draw_number);
  const rows = [["STT","Lớp","Trạng thái","Thời điểm"], ...sorted.map(d => [
    String(d.draw_number).padStart(2,"0"), d.class_name, "Đã bốc thăm",
    d.created_at ? new Date(d.created_at).toLocaleString("vi-VN") : ""
  ])];
  const csv = "\uFEFF" + rows.map(r => r.map(v => `"${String(v).replaceAll('"','""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], {type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href = url; a.download = "ket-qua-boc-tham-cam-hoa-20-11.csv"; a.click();
  URL.revokeObjectURL(url);
}
// ===== XUẤT KẾT QUẢ HỘI THI TRÒ CHƠI DÂN GIAN 18/12 =====
function exportCsv18() {
  const sorted = [...draws18].sort((a, b) => {
    if (Number(a.grade) !== Number(b.grade)) {
      return Number(a.grade) - Number(b.grade);
    }
    return a.draw_number - b.draw_number;
  });

  const rows = [
    ["Khối", "STT", "Lớp", "Trạng thái", "Thời điểm"],
    ...sorted.map(d => [
      d.grade,
      String(d.draw_number).padStart(2, "0"),
      d.class_name,
      "Đã bốc thăm",
      d.created_at
        ? new Date(d.created_at).toLocaleString("vi-VN")
        : ""
    ])
  ];

  const csv = "\uFEFF" + rows
    .map(r => r.map(v =>
      `"${String(v).replaceAll('"', '""')}"`
    ).join(","))
    .join("\r\n");

  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" })
  );

  const a = document.createElement("a");
  a.href = url;
  a.download = "ket-qua-tro-choi-dan-gian-18-12.csv";
  a.click();

  URL.revokeObjectURL(url);
}
// ===== HIỂN THỊ KẾT QUẢ HỘI THI 18/12 =====
function render18() {
  const maxNumbers = { 6: 9, 7: 7, 8: 6, 9: 6 };

  let html = "";

  for (const grade of [6, 7, 8, 9]) {
    const gradeDraws = draws18
      .filter(d => Number(d.grade) === grade)
      .sort((a, b) => a.draw_number - b.draw_number);

    html += `
      <div class="grade-results">
        <h3>KẾT QUẢ KHỐI ${grade}
          (${gradeDraws.length}/${maxNumbers[grade]} lớp)
        </h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>STT</th>
                <th>Lớp</th>
                <th>Trạng thái</th>
                <th>Thời điểm</th>
              </tr>
            </thead>
            <tbody>
              ${gradeDraws.length
                ? gradeDraws.map(d => `
                  <tr>
                    <td><b>${String(d.draw_number).padStart(2, "0")}</b></td>
                    <td><b>${escapeHtml(d.class_name)}</b></td>
                    <td><span class="status-done">Đã bốc thăm</span></td>
                    <td>${d.created_at ? new Date(d.created_at).toLocaleString("vi-VN") : "—"}</td>
                  </tr>
                `).join("")
                : `<tr><td colspan="4" class="empty">Khối ${grade} chưa có lớp bốc thăm.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  $("results-18").innerHTML = html;

  const grade = Number($("grade-select-18").value);
  const classSelect = $("class-select-18");
  const current = classSelect.value;
classSelect.disabled = !grade;

  if (grade) {
    const used = new Set(
      draws18
        .filter(d => Number(d.grade) === grade)
        .map(d => d.class_name)
    );

    const gradeClasses = classes.filter(
      c => c.startsWith(String(grade))
    );

    classSelect.innerHTML =
      '<option value="">-- Chọn lớp --</option>' +
      gradeClasses.map(c =>
        `<option value="${c}" ${used.has(c) ? "disabled" : ""}>
          Lớp ${c}${used.has(c) ? " — đã bốc thăm" : ""}
        </option>`
      ).join("");

    if (current && !used.has(current)) {
      classSelect.value = current;
    }
  } else {
    classSelect.innerHTML =
      '<option value="">-- Chọn lớp --</option>';
  }

  const gradeCount = grade
    ? draws18.filter(d => Number(d.grade) === grade).length
    : 0;

  const gradeFull = grade && gradeCount >= maxNumbers[grade];

  $("draw-button-18").disabled =
    isLocked18 || !grade || gradeFull || !classSelect.value;

  $("draw-button-18").textContent = isLocked18
    ? "HỆ THỐNG ĐANG KHÓA"
    : gradeFull
      ? `KHỐI ${grade} ĐÃ HOÀN THÀNH`
      : "🎟 BỐC THĂM NGAY";

  $("status-18").textContent = isLocked18
    ? "Hệ thống đang khóa bốc thăm."
    : "Hệ thống đang mở bốc thăm.";
}

// ===== TẢI DỮ LIỆU HỘI THI 18/12 =====
async function loadState18() {
  const [
    { data: drawData, error: drawError },
    { data: lockData, error: lockError }
  ] = await Promise.all([
    supabase.rpc("get_draws_2026_12_18"),
    supabase.rpc("get_event_status_2026_12_18")
  ]);

  if (drawError) throw drawError;
  if (lockError) throw lockError;

  draws18 = drawData || [];
  isLocked18 = lockData === true;

  render18();
} 

// ===== CHỌN KHỐI VÀ CẬP NHẬT DANH SÁCH LỚP =====
$("grade-select-18").addEventListener("change", () => {
  $("class-select-18").value = "";
  $("class-code-18").value = "";
  $("result-card-18").classList.add("hidden");
  $("message-18").textContent = "";
  render18();
});

// ===== THỰC HIỆN BỐC THĂM HỘI THI 18/12 =====
async function drawOnce18() {
  const grade = Number($("grade-select-18").value);
  const className = $("class-select-18").value;
  const code = $("class-code-18").value.trim();

  if (!grade) {
    $("message-18").textContent = "Vui lòng chọn khối.";
    return;
  }

  if (!className) {
    $("message-18").textContent = "Vui lòng chọn lớp.";
    return;
  }

  if (!code) {
    $("message-18").textContent = "Vui lòng nhập mã bốc thăm của lớp.";
    return;
  }

  if (isLocked18) {
    $("message-18").textContent = "Hệ thống đang khóa bốc thăm.";
    return;
  }

  if (draws18.some(d => d.class_name === className)) {
    $("message-18").textContent = "Lớp này đã bốc thăm, không thể bốc lại.";
    return;
  }

  $("draw-button-18").disabled = true;
  $("draw-button-18").textContent = "ĐANG BỐC THĂM…";
  $("message-18").textContent = "Hệ thống đang xác nhận và chọn số thứ tự...";

  try {
    const { data, error } = await supabase.rpc("draw_once_by_grade", {
      p_class_name: className,
      p_access_code: code
    });

    $("class-code-18").value = "";

    if (error) throw error;

    const result = Array.isArray(data) ? data[0] : data;

    if (!result) {
      throw new Error("Không nhận được kết quả bốc thăm.");
    }

    $("result-class-18").textContent = `LỚP ${result.class_name}`;
    $("result-number-18").textContent =
      `SỐ ${String(result.draw_number).padStart(2, "0")}`;

    $("result-card-18").classList.remove("hidden");

    $("message-18").textContent =
      `Chúc mừng lớp ${result.class_name}! Kết quả đã được ghi nhận.`;

    try {
      await loadState18();
    } catch (refreshError) {
      $("message-18").textContent =
        "Kết quả đã ghi nhận nhưng chưa tải được danh sách. Vui lòng tải lại trang.";
    }

  } catch (error) {
    $("message-18").textContent =
      error.message || "Không thể thực hiện bốc thăm. Vui lòng thử lại.";

  } finally {
    render18();
  }
}
$("class-select-18").addEventListener("change", () => {
  $("draw-button-18").disabled =
    isLocked18 ||
    !$("grade-select-18").value ||
    !$("class-select-18").value;

  $("result-card-18").classList.add("hidden");
  $("message-18").textContent = "";
});
// ===== CHUYỂN ĐỔI GIỮA HAI HỘI THI =====
function switchEvent(eventName) {
  const oldHero = document.querySelector("#app > header.hero");
  const oldMain = document.querySelector("#app > main.container");
  const oldFooter = document.querySelector("#app > footer");
  const newEvent = $("event-18-12-view");

  const showNewEvent = eventName === "18-12";

  oldHero.classList.toggle("hidden", showNewEvent);
  oldMain.classList.toggle("hidden", showNewEvent);
  oldFooter.classList.toggle("hidden", showNewEvent);
  newEvent.classList.toggle("hidden", !showNewEvent);

  $("event-20-11").classList.toggle("active", !showNewEvent);
  $("event-18-12").classList.toggle("active", showNewEvent);
}
$("event-20-11").addEventListener("click", () => {
  switchEvent("20-11");
});

$("event-18-12").addEventListener("click", () => {
  switchEvent("18-12");
});

// Mặc định mở hội thi cắm hoa 20/11
switchEvent("20-11");
$("draw-button").addEventListener("click", drawOnce);
$("draw-button-18").addEventListener("click", drawOnce18);
$("save-event-content").addEventListener("click", saveEventContent);
$("admin-toggle").addEventListener("click", () => $("admin-box").classList.toggle("hidden"));
$("login-button").addEventListener("click", loginAdmin);
$("lock-button").addEventListener("click", setLock);
$("lock-button-18").addEventListener("click", setLock18);
$("reset-button").addEventListener("click", resetDraws);
$("reset-button-18").addEventListener("click", resetDraws18);
$("logout-button").addEventListener("click", async () => {
  await supabase.auth.signOut();
  isAdmin = false;
  $("admin-controls").classList.add("hidden");
  $("admin-login").classList.remove("hidden");
  message("Đã đăng xuất.", "success");
});
$("export-button").addEventListener("click", exportCsv);
$("export-button-18").addEventListener("click", exportCsv18);
$("print-button").addEventListener("click", () => window.print());
$("print-button-18").addEventListener("click", () => window.print());
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  showSetupError("Ứng dụng chưa được kết nối Supabase. Quản trị viên cần cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY theo hướng dẫn trong README.");
} else {
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

loadState()
  .then(subscribeRealtime)
  .catch(err => {
    showSetupError("Không tải được dữ liệu hội thi 20/11: " + err.message);
  });

loadState18().catch(err => {
  $("message-18").textContent =
    "Không tải được dữ liệu hội thi 18/12: " + err.message;
});

  supabase.auth.onAuthStateChange(() => {});
}
