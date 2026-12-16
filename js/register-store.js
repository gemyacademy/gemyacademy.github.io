/* كتابة طلب التسجيل في Firestore */
import { fs, ref } from './app.js';
export async function save(v) {
  const courseId = v.type === 'free' ? 'free' : v.courseId;
  try {
    await fs.setDoc(ref('registrations', v.email + '__' + courseId), {
      fullName: v.fullName, email: v.email, phone: v.phone, type: v.type, courseId, courseName: v.courseName,
      paymentMethod: v.paymentMethod, senderName: v.senderName, transferRef: v.transferRef, notes: v.notes,
      status: 'new', createdAt: fs.serverTimestamp(), notified: false,
    });
    return 'saved';
  } catch (e) {
    // القواعد ترفض الكتابة فوق طلب موجود: يعني نفس البريد والكورس مسجلين
    if (e.code === 'permission-denied') return 'duplicate';
    throw e;
  }
}
