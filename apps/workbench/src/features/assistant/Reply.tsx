import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { useState } from 'react'
import { Copy } from 'lucide-react'

export default function Reply({ text }: { text: string }) {
  const [status, set] = useState('复制回复')
  return (
    <div className="reply">
      <Markdown remarkPlugins={[gfm]} skipHtml disallowedElements={['img', 'a', 'input']} unwrapDisallowed>
        {text}
      </Markdown>
      {text && (
        <button
          className="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              set('已复制')
            } catch {
              set('请选中文字复制')
            }
          }}
        >
          <Copy />
          {status}
        </button>
      )}
    </div>
  )
}
