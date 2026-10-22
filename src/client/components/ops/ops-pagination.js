/**
 * Shared Ant Design Table pagination presets for Ops Center.
 */

export const OPS_PAGE_SIZE_OPTIONS = ['10', '20', '30', '50', '100']
export const OPS_DEFAULT_PAGE_SIZE = 10

/**
 * Build controlled pagination props.
 * @param {{ page: number, pageSize: number, setPage: Function, setPageSize: Function, total?: number }} opts
 */
export function opsTablePagination ({
  page,
  pageSize,
  setPage,
  setPageSize,
  total
} = {}) {
  const size = Number(pageSize) > 0 ? Number(pageSize) : OPS_DEFAULT_PAGE_SIZE
  const current = Number(page) > 0 ? Number(page) : 1
  return {
    current,
    pageSize: size,
    total,
    showSizeChanger: true,
    pageSizeOptions: OPS_PAGE_SIZE_OPTIONS,
    showQuickJumper: true,
    showTotal: (t) => `共 ${t} 条`,
    onChange: (nextPage, nextSize) => {
      const ns = Number(nextSize) || size
      if (ns !== size) {
        setPageSize?.(ns)
        setPage?.(1)
      } else {
        setPage?.(Number(nextPage) || 1)
      }
    }
  }
}
