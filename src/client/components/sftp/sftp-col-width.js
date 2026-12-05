/** 列最小宽度 / 默认宽度（px），按「完整展示」估算，可拖拽调大 */
export const SFTP_COL_WIDTH = {
  name: { min: 140, def: 200 },
  size: { min: 72, def: 88 },
  modifyTime: { min: 140, def: 156 },
  color: { min: 48, def: 64 },
  accessTime: { min: 140, def: 156 },
  owner: { min: 64, def: 80 },
  group: { min: 64, def: 80 },
  mode: { min: 72, def: 88 },
  path: { min: 100, def: 140 },
  ext: { min: 48, def: 56 }
}

/** Excel 风格行号列（固定，不参与排序/置顶变化规则：始终按当前可见列表 1..n） */
export const ROW_INDEX_WIDTH = 44

export const SFTP_COL_ORDER_DEFAULT = [
  'name',
  'size',
  'modifyTime',
  'color'
]

export function colMin (id) {
  return SFTP_COL_WIDTH[id]?.min || 48
}

export function colDef (id) {
  return SFTP_COL_WIDTH[id]?.def || 80
}

export function totalColWidth (properties) {
  const cols = (properties || []).reduce((sum, p) => sum + (Number(p.size) || colDef(p.id)), 0)
  return cols + ROW_INDEX_WIDTH
}

/** 旧布局自动升级到 名称/大小/修改时间/颜色 */
export function normalizeEnabledProps (raw) {
  if (
    !raw ||
    (raw.length === 3 &&
      raw[0] === 'name' &&
      raw[1] === 'size' &&
      raw[2] === 'modifyTime') ||
    (raw.length === 4 &&
      raw[0] === 'name' &&
      raw[1] === 'size' &&
      raw[2] === 'color' &&
      raw[3] === 'modifyTime')
  ) {
    return [...SFTP_COL_ORDER_DEFAULT]
  }
  return raw
}
