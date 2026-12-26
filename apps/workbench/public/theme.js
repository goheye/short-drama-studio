try {
  const mode = localStorage.getItem('workbench-appearance')
  if (mode === 'dark' || mode === 'system') document.documentElement.dataset.theme = mode
  if (mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.dataset.scheme = 'dark'
} catch {}
