import { Harbor } from '../../shared/appearance/Harbor.tsx'
import { useState } from 'react'
import { ArrowRight, Clapperboard, Upload } from 'lucide-react'

export function ImportForm({ upload, busy }: { upload: (file: File, name: string) => void; busy: boolean }) {
  const [file, pick] = useState<File>(),
    [name, rename] = useState('')
  return (
    <form
      className="import"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const f = e.dataTransfer.files[0]
        if (!busy && f && /\.docx$/i.test(f.name)) {
          pick(f)
          rename(f.name.slice(0, -5).slice(0, 60))
        }
      }}
      onSubmit={(e) => {
        e.preventDefault()
        if (file) upload(file, name.trim())
      }}
    >
      <label className="pick">
        <Upload />
        <strong>{file?.name ?? '选择 Word 原稿'}</strong>
        <small>{file ? '点击重新选择' : 'DOCX · 每集以独立一行的「第1集」开始'}</small>
        <input
          type="file"
          accept=".docx"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0]
            pick(f)
            if (f) rename(f.name.replace(/\.docx$/i, '').slice(0, 60))
          }}
        />
      </label>
      {file && (
        <label>
          项目名称
          <input type="text" value={name} onChange={(e) => rename(e.target.value)} required maxLength={60} />
        </label>
      )}
      <div className="flex">
        <small>导入只在本机解析</small>
        <button className="primary right" disabled={!file || busy || !name.trim()}>
          导入原稿 <ArrowRight />
        </button>
      </div>
    </form>
  )
}
export function Lobby({
  upload,
  busy,
  error,
}: {
  upload: (file: File, name: string) => void
  busy: boolean
  error: string
}) {
  return (
    <>
      <header>
        <div className="wrap flex">
          <Clapperboard />
          <strong>新建项目</strong>
        </div>
      </header>
      <main className="wrap lobby">
        <div className="intro">
          <Harbor />
          <h1>从一份原稿开始改编</h1>
          <p>先核对人物与故事，再审阅改编蓝本。确认方向后，按集写作与交付。</p>
        </div>
        {error && (
          <div role="alert" className="alert">
            {error}
          </div>
        )}
        <section className="paper pad">
          <ImportForm upload={upload} busy={busy} />
        </section>
        <p className="muted">项目和审阅记录保存在这台电脑上，可从侧栏随时打开。</p>
      </main>
    </>
  )
}
