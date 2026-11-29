import { useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import { FaRobot, FaHeart, FaStop, FaSave, FaRedo } from "react-icons/fa";
import { getAiReviewStatus, startAiBatch, getAiBatch, cancelAiBatch, applyAiBatchScores } from "../callapi/callapi_user.jsx";

// ปุ่ม "ตรวจด้วย AI ทั้งหมด" ระดับงาน — ตรวจทุกคนที่ส่งงานนี้ (ทุกห้อง) ทีเดียว แล้วกดบันทึกคะแนนที่เสนอได้ในครั้งเดียว
// เซิร์ฟเวอร์ตรวจทีละงานในเบื้องหลัง (ปิดหน้านี้ได้ งานยังเดินต่อ) • คนที่ถูกแจ้งเตือนว่าน่าเป็นห่วงจะไม่ถูกบันทึกคะแนนอัตโนมัติ
const SECONDS_PER_ITEM = { local: 35, cloudflare: 8, claude: 10 };

export default function AiBatchReview({ assId, maxScore, onApplied }) {
  const [status, setStatus] = useState(null); // /ai-review/status
  const [data, setData] = useState(null); // { job, items }
  const [busy, setBusy] = useState(false);
  const [withComment, setWithComment] = useState(true);
  const timer = useRef(null);

  const refresh = async () => {
    try {
      const d = await getAiBatch(assId);
      setData(d);
      return d;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    getAiReviewStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    if (!assId || !status?.enabled) return;
    refresh();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assId, status?.enabled]);

  const jobState = data?.job?.state;
  // กดหยุดแล้ว งานที่กำลังตรวจอยู่ยังต้องรอให้เสร็จ (current ยังไม่ว่าง) — ถามความคืบหน้าต่อจนเสร็จจริง
  const finishing = jobState === "cancelled" && !!data?.job?.current;
  const active = jobState === "running" || jobState === "queued" || finishing;

  // ถามความคืบหน้าทุก 3 วินาทีระหว่างตรวจ
  useEffect(() => {
    clearTimeout(timer.current);
    if (!active) return;
    timer.current = setTimeout(refresh, 3000);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!status?.enabled || !data) return null;

  const items = data.items || [];
  const job = data.job || {};
  const pending = items.filter((x) => x.score == null && !x.review);
  const reviewed = items.filter((x) => x.review);
  const concerns = items.filter((x) => x.review?.concern);
  const applicable = items.filter((x) => x.score == null && x.review && !x.review.concern && x.review.suggested_score != null);
  const processed = (job.done || 0) + (job.failed || 0) + (job.skipped || 0);
  const pct = job.total ? Math.round((processed / job.total) * 100) : 0;
  const etaMin = Math.max(1, Math.ceil(((job.total || 0) - processed) * (SECONDS_PER_ITEM[status.provider] || 20) / 60));

  const start = async (redo = false) => {
    const n = redo ? items.length : pending.length;
    const ok = await Swal.fire({
      icon: "question",
      title: redo ? "ตรวจใหม่ทุกคนด้วย AI?" : `ตรวจด้วย AI ทั้งหมด ${n} งาน?`,
      html: `ตรวจทุกคนที่ส่งงานนี้ (ทุกห้อง) • ใช้เวลาประมาณ ${Math.max(1, Math.ceil(n * (SECONDS_PER_ITEM[status.provider] || 20) / 60))} นาที<br/>ปิดหน้านี้ได้ ระบบตรวจต่อในเบื้องหลัง<br/><span style="color:#6b7280;font-size:13px">ยังไม่บันทึกคะแนนจนกว่าครูกด "บันทึกคะแนนทั้งหมด"</span>`,
      showCancelButton: true, confirmButtonText: "เริ่มตรวจ", cancelButtonText: "ยกเลิก", confirmButtonColor: "#ec4899",
    });
    if (!ok.isConfirmed) return;
    setBusy(true);
    try {
      const r = await startAiBatch(assId, { redo });
      if (r?.message && !r.total) Swal.fire({ icon: "info", title: r.message, timer: 1800, showConfirmButton: false });
      await refresh();
    } catch (err) {
      Swal.fire({ icon: "error", title: "เริ่มตรวจไม่สำเร็จ", text: err.response?.data?.message || "ลองใหม่อีกครั้ง" });
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try { await cancelAiBatch(assId); await refresh(); } finally { setBusy(false); }
  };

  const apply = async () => {
    const ok = await Swal.fire({
      icon: "question",
      title: `บันทึกคะแนนที่ AI เสนอ ${applicable.length} คน?`,
      html: `บันทึกเฉพาะคนที่ยังไม่มีคะแนน${concerns.length ? `<br/>ข้าม ${concerns.length} คนที่ระบบแจ้งเตือน (ครูควรอ่านเอง)` : ""}<br/>${withComment ? "ใส่ข้อเสนอแนะของ AI ลงความคิดเห็นครู (เฉพาะคนที่ยังไม่มี)<br/>" : ""}<span style="color:#6b7280;font-size:13px">ยังไม่ส่งคืนให้นักเรียน แก้คะแนนรายคนได้ตามปกติ</span>`,
      showCancelButton: true, confirmButtonText: "บันทึก", cancelButtonText: "ยกเลิก", confirmButtonColor: "#ec4899",
    });
    if (!ok.isConfirmed) return;
    setBusy(true);
    try {
      const r = await applyAiBatchScores(assId, { withComment });
      await refresh();
      onApplied?.();
      Swal.fire({ icon: "success", title: `บันทึกคะแนนแล้ว ${r.applied} คน`, timer: 1500, showConfirmButton: false });
    } catch (err) {
      Swal.fire({ icon: "error", title: "บันทึกไม่สำเร็จ", text: err.response?.data?.message || "ลองใหม่อีกครั้ง" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-2xl border border-pink-100 bg-pink-50/40 px-4 py-3.5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-pink-100 text-pink-600 flex items-center justify-center"><FaRobot /></span>
          <div>
            <div className="text-[14.5px] font-semibold text-gray-900">ตรวจด้วย AI ทั้งงาน</div>
            <div className="text-[12.5px] text-gray-500">
              ส่งแล้ว {items.length} • ตรวจด้วย AI แล้ว {reviewed.length} • รอตรวจ {pending.length}
              {concerns.length > 0 && <span className="text-rose-600"> • แจ้งเตือน {concerns.length}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {active ? (
            <button type="button" onClick={cancel} disabled={busy || finishing} className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-gray-600 text-[14px] font-medium hover:bg-gray-50 disabled:opacity-50 inline-flex items-center gap-1.5">
              <FaStop className="text-[11px]" /> หยุดตรวจ
            </button>
          ) : (
            <>
              <button type="button" onClick={() => start(false)} disabled={busy || pending.length === 0} className="h-9 px-4 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-[14px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed">
                {pending.length ? `ตรวจด้วย AI ทั้งหมด (${pending.length} งาน)` : "ตรวจครบทุกงานแล้ว"}
              </button>
              {reviewed.length > 0 && (
                <button type="button" onClick={() => start(true)} disabled={busy} title="ตรวจใหม่ทุกคน" className="h-9 w-9 rounded-xl border border-pink-200 bg-white text-pink-500 hover:bg-pink-50 disabled:opacity-50 inline-flex items-center justify-center">
                  <FaRedo className="text-[12px]" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {active && (
        <div className="mt-3">
          <div className="h-2 rounded-full bg-white overflow-hidden border border-pink-100">
            <div className="h-full bg-pink-400 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 text-[12.5px] text-gray-500">
            {finishing ? "กำลังหยุด — รอให้งานที่กำลังตรวจอยู่เสร็จก่อน" : jobState === "queued" ? `รอคิว (ลำดับที่ ${job.position || 1}) — มีงานอื่นกำลังตรวจอยู่` : `กำลังตรวจ ${processed}/${job.total} งาน • เหลืออีกประมาณ ${etaMin} นาที • ปิดหน้านี้ได้`}
          </div>
        </div>
      )}

      {!active && jobState === "stopped" && (
        <div className="mt-2 text-[13px] text-rose-600">หยุดตรวจกลางคัน: {job.stop_reason || "AI ใช้งานไม่ได้"}</div>
      )}
      {!active && (job.skipped > 0 || job.failed > 0) && (
        <div className="mt-2 text-[12.5px] text-gray-500">
          ตรวจไม่ได้ {job.skipped + job.failed} งาน (เช่น ไม่มีข้อความให้อ่าน) — ตรวจรายคนได้ตามปกติ
        </div>
      )}

      {concerns.length > 0 && (
        <div className="mt-3 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-[13px] text-rose-800 flex gap-2">
          <FaHeart className="mt-0.5 shrink-0 text-rose-500" />
          <span>
            <b>ควรอ่านงานของนักเรียนเหล่านี้ด้วยตนเอง:</b> {concerns.map((x) => x.fullname || `#${x.send_id}`).join(", ")}
            <span className="text-rose-500"> (ระบบไม่เสนอคะแนนให้)</span>
          </span>
        </div>
      )}

      {!active && applicable.length > 0 && maxScore != null && (
        <div className="mt-3 flex items-center gap-3 flex-wrap">
          <button type="button" onClick={apply} disabled={busy} className="h-9 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[14px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">
            <FaSave className="text-[12px]" /> บันทึกคะแนนที่ AI เสนอทั้งหมด ({applicable.length} คน)
          </button>
          <label className="inline-flex items-center gap-1.5 text-[13px] text-gray-600 cursor-pointer">
            <input type="checkbox" checked={withComment} onChange={(e) => setWithComment(e.target.checked)} className="accent-pink-500" />
            ใส่ข้อเสนอแนะของ AI ลงความคิดเห็นครูด้วย
          </label>
        </div>
      )}
      <div className="mt-2 text-[12px] text-gray-400">
        AI ดูแค่ว่าตอบครบไหมและมีอะไรน่าเป็นห่วงไหม • ตอบครบได้เต็ม • ตอบเกือบครบ 80% • ตอบน้อย 50% • ไม่ได้ตอบ ระบบไม่เสนอคะแนน • ครูแก้คะแนนรายคนได้เสมอ
      </div>
    </div>
  );
}
