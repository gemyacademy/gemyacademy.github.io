(function () {
  'use strict';
  var URL_EXEC = 'https://script.google.com/macros/s/AKfycbzqL9lb2_ZM6SmLki1-TNjAN0ZYY1hqZFT_l7IU_4noBq9f8EfNOjHzAWsRw7C5YSdKQg/exec';
  var PAID = 'اشتراك مدفوع', FREE = 'اشتراك مجاني';
  var LIVE = location.hostname === 'gemyacademy.github.io';

  var form = document.getElementById('reg');
  var send = document.getElementById('send');
  var payment = document.getElementById('payment');
  var freeNote = document.getElementById('free-note');
  var result = document.getElementById('result');
  var el = function (id) { return document.getElementById(id); };
  var busy = false;
  var lastSent = '';

  function syncType() {
    var paid = el('type').value === PAID;
    payment.hidden = !paid;
    payment.disabled = !paid;
    freeNote.hidden = el('type').value !== FREE;
    el('method').required = paid;
    el('sender').required = paid;
  }

  function latinDigits(s) {
    return s.replace(/[٠-٩۰-۹]/g, function (d) { return String(d.charCodeAt(0) & 15); });
  }

  function problem(input) {
    var v = input.value.trim();
    if (input.required && !v) return 'الحقل ده مطلوب';
    if (!v) return '';
    if (input.id === 'name' && v.length < 3) return 'اكتب الاسم بالكامل';
    if (input.id === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'اكتب بريد إلكتروني صحيح';
    if (input.id === 'phone' && !/^\+?\d{10,15}$/.test(latinDigits(v).replace(/[\s()-]/g, ''))) return 'اكتب رقم صحيح من 10 إلى 15 رقم';
    return '';
  }

  function check(input) {
    var message = problem(input);
    el(input.id + '-error').textContent = message;
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (message) input.setAttribute('aria-describedby', input.id + '-error');
    return !message;
  }

  function inputs() {
    return Array.prototype.filter.call(form.querySelectorAll('input,select,textarea'), function (i) {
      return !i.closest('fieldset[disabled]');
    });
  }

  function payload() {
    var data = {};
    // الحقول التسعة ترسل دائمًا، وحقول الدفع فارغة في الاشتراك المجاني
    Array.prototype.forEach.call(form.querySelectorAll('input,select,textarea'), function (i) {
      data[i.name] = i.closest('fieldset[disabled]') ? '' : i.value.trim();
    });
    var phone = el('phone');
    data[phone.name] = latinDigits(data[phone.name]).replace(/[\s()-]/g, '');
    // الفاصلة العليا تجعل الشيت يحفظ القيمة كنص (الصفر الأول) ولا ينفذ أي معادلة
    Object.keys(data).forEach(function (key) {
      var value = data[key];
      if (value && (key === phone.name || key === el('ref').name || /^[=+\-@]/.test(value))) data[key] = "'" + value;
    });
    return data;
  }

  // يقرأ رد Apps Script إن كان JSON صريحًا، وغير ذلك يعتبر غير مؤكد
  function outcome(text) {
    var reply;
    try { reply = JSON.parse(text); } catch (e) { return 'unknown'; }
    if (!reply) return 'unknown';
    var state = String(reply.status || reply.result || '').toLowerCase();
    if (reply.success === false || reply.ok === false || state === 'error') return 'rejected';
    if (reply.success === true || reply.ok === true || state === 'success' || state === 'ok') return 'saved';
    return 'unknown';
  }

  function show(title, text) {
    el('result-title').textContent = title;
    el('result-text').textContent = text;
    form.hidden = true;
    result.hidden = false;
    result.focus();
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;
    var bad = inputs().filter(function (i) { return !check(i); });
    if (bad.length) { bad[0].focus(); return; }

    var body = JSON.stringify(payload());
    if (body === lastSent) {
      show('الطلب ده اتبعت قبل كده', 'مش هنبعته تاني علشان ما يتكررش. للتأكد من وصوله كلمنا على واتساب.');
      return;
    }
    busy = true;
    send.disabled = true;
    send.textContent = 'جارٍ إرسال طلبك...';
    if (window.GEMY_FIREBASE) { sendToDatabase(body); return; }
    sendLegacy(body);
  });

  function done() {
    busy = false;
    send.disabled = false;
    send.textContent = 'إرسال طلب الاشتراك';
  }

  // النظام الجديد: Firestore هو المصدر الأساسي، ونسخة للشيت القديم لحين التأكد من نجاح الإطلاق
  function sendToDatabase(body) {
    var paid = el('type').value === PAID;
    var value = function (id) { return el(id).value.trim(); };
    var values = {
      fullName: value('name'), email: value('email').toLowerCase(), phone: latinDigits(value('phone')).replace(/[\s()-]/g, ''),
      type: paid ? 'paid' : 'free', courseId: el('course').selectedOptions[0].getAttribute('data-id'), courseName: value('course'),
      paymentMethod: paid ? value('method') : '', senderName: paid ? value('sender') : '', transferRef: paid ? value('ref') : '',
      notes: value('notes')
    };
    import('./js/register-store.js').then(function (store) { return store.save(values); }).then(function (state) {
      lastSent = body;
      if (state === 'duplicate') {
        show('طلبك مسجل قبل كده', 'فيه طلب بنفس البيانات عندنا. لو محتاج تعديل أو متابعة كلمنا على واتساب.');
      } else {
        if (LIVE) fetch(URL_EXEC, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body }).catch(function () {});
        show('طلبك وصل', 'البيانات اتسجلت، وطلبك دلوقتي في انتظار مراجعة الإدارة. روابط الوصول بتتبعت بعد الموافقة فقط.');
      }
      done();
    }).catch(function () {
      // التجارب خارج الموقع المنشور لا تكتب في الشيت الحقيقي أبدًا
      if (LIVE) { sendLegacy(body); return; }
      show('الطلب ما اتسجلش', 'بيئة تجريبية: قاعدة البيانات رفضت الطلب أو مش متاحة.');
      done();
    });
  }

  function sendLegacy(body) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 30000);

    fetch(URL_EXEC, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: body,
      signal: controller.signal
    }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.text();
    }).then(function (text) {
      var state = outcome(text);
      if (state === 'saved') {
        lastSent = body;
        show('طلبك وصل', 'البيانات اتسجلت، وطلبك دلوقتي في انتظار مراجعة الإدارة. روابط الوصول بتتبعت بعد الموافقة فقط.');
      } else if (state === 'rejected') {
        show('الطلب ما اتسجلش', 'النظام رفض الطلب. بياناتك لسه موجودة في النموذج؛ حاول تاني أو كلمنا على واتساب.');
      } else {
        lastSent = body;
        show('طلبك اتبعت، لكن لسه محتاج تأكيد', 'ما قدرناش نتأكد إن البيانات اتحفظت. أكّد معانا على واتساب. الاشتراك مش بيتفعّل إلا بعد مراجعة الإدارة.');
      }
    }).catch(function () {
      show('ما قدرناش نتأكد من إرسال الطلب', 'ممكن الاتصال يكون اتقطع. قبل ما تبعت تاني، اسألنا على واتساب علشان الطلب ما يتكررش. بياناتك لسه موجودة في النموذج.');
    }).then(function () {
      clearTimeout(timer);
      done();
    });
  }

  el('again').addEventListener('click', function () {
    result.hidden = true;
    form.hidden = false;
    el('name').focus();
  });
  form.addEventListener('input', function (e) {
    if (e.target.getAttribute('aria-invalid') === 'true') check(e.target);
  });
  el('type').addEventListener('change', syncType);

  var wanted = new URLSearchParams(location.search).get('course');
  Array.prototype.forEach.call(el('course').options, function (o) {
    if (wanted && o.getAttribute('data-id') === wanted) o.selected = true;
  });
  var kind = new URLSearchParams(location.search).get('type');
  if (kind === 'free') el('type').value = FREE;
  if (kind === 'paid') el('type').value = PAID;
  syncType();
  send.disabled = false;
})();
