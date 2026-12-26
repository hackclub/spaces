try {
  document.documentElement.setAttribute('data-theme', localStorage.getItem('theme') || 'light');
} catch {
  document.documentElement.setAttribute('data-theme', 'light');
}
