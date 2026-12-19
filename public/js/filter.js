// Gallery filter: choosing a dropdown value shows the matching designs at once. Without this script the Show button does the same.
document.querySelectorAll('select[data-autosubmit]').forEach(function (s) {
  s.addEventListener('change', function () { if (s.form) s.form.submit(); });
});
