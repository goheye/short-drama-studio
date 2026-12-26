try {
  const mode = localStorage.getItem('workbench-appearance')
  if (mode === 'dark' || mode === 'system') document.documentElement.dataset.theme = mode
  if (mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.dataset.scheme = 'dark'
} catch {}
try {
  const accent = localStorage.getItem('workbench-accent')
  if (accent) document.documentElement.dataset.accent = accent
  if (localStorage.getItem('workbench-paper') === 'warm') document.documentElement.dataset.paper = 'warm'
} catch {}
