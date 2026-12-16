(function () {
  'use strict';
  var URL_EXEC = 'https://script.google.com/macros/s/AKfycbzqL9lb2_ZM6SmLki1-TNjAN0ZYY1hqZFT_l7IU_4noBq9f8EfNOjHzAWsRw7C5YSdKQg/exec';
  var NOTES = 'ملاحظات أو استفسارات إضافية (اختياري)';   // اسم العمود في الشيت
  var NOTES_OLD = 'ملاحظات أو استفسارات إضافية';         // الاسم الذي كان يرسله الموقع
  var PAID = 'اشتراك مدفوع', FREE = 'اشتراك مجاني';

  var form = document.getElementById('reg');
  var send = document.getElementById('send');
  var payment = document.getElementById('payment');
  var freeNote = document.getElementById('free-note');
  var result = document.getElementById('result');
  var el = function (id) { return document.getElementById(id); };
  var busy = false;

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
    data[NOTES_OLD] = data[NOTES];
    return data;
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

    busy = true;
    send.disabled = true;
    send.textContent = 'جارٍ إرسال طلبك...';
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 20000);

    // no-cors: المتصفح لا يقرأ رد الخادم، لذلك لا نعلن نجاح الحفظ
    fetch(URL_EXEC, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload()),
      signal: controller.signal
    }).then(function () {
      show('طلبك اتبعت، لكن لسه محتاج تأكيد',
        'المتصفح ما يقدرش يتأكد إن البيانات اتحفظت. أكّد معانا على واتساب. الاشتراك مش بيتفعّل إلا بعد مراجعة الإدارة.');
    }).catch(function () {
      show('ما قدرناش نتأكد من إرسال الطلب',
        'ممكن الاتصال يكون اتقطع. قبل ما تبعت تاني، اسألنا على واتساب علشان الطلب ما يتكررش. بياناتك لسه موجودة في النموذج.');
    }).then(function () {
      clearTimeout(timer);
      busy = false;
      send.disabled = false;
      send.textContent = 'إرسال طلب الاشتراك';
    });
  });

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
  syncType();
  send.disabled = false;
})();
