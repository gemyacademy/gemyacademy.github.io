var copyButton = document.getElementById('copy');
copyButton.addEventListener('click', function () {
  function fail() {
    getSelection().selectAllChildren(document.getElementById('num'));
    copyButton.textContent = 'الرقم متحدد، انسخه';
  }
  try {
    navigator.clipboard.writeText('01092196996').then(function () {
      copyButton.textContent = 'اتنسخ الرقم';
    }, fail);
  } catch (e) { fail(); }
});
