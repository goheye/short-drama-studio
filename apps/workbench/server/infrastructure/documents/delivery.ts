import type { Mapping, Manuscript } from '../../../shared/domain/model.ts'
import ExcelJS from 'exceljs'
export const names = ['海外版剧本.md', '剧集映射表.xlsx']
export async function deliver(map: Mapping[], scripts: Manuscript[]) {
  const doc = scripts.map((s) => '第 ' + s.no + ' 集\n\n' + s.text).join('\n\n') + '\n'
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('剧集映射', { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = ['新集号', '原集号', '状态'].map((header) => ({ header, width: 18 }))
  for (const m of map)
    sheet.addRow([m.no, m.original, m.no === null ? '删除' : m.original === null ? '新增' : '保留'])
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF215E54' } }
  sheet.autoFilter = 'A1:C1'
  return [Buffer.from(doc), Buffer.from(await book.xlsx.writeBuffer())]
}
