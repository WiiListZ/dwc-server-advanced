import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type FilterFn,
  type SortingState,
} from "@tanstack/react-table"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"

import { SearchInput } from "@/components/filters"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PAGE_SIZES } from "@/lib/hooks"
import { cn } from "@/lib/utils"

type DataTableProps<T> = {
  columns: ColumnDef<T, any>[]
  data: T[]
  /** Which rows match the search. Leave it out when the rows are already filtered. */
  filterFn?: (row: T, query: string) => boolean
  emptyTitle?: string
  emptyDescription?: string
  loading?: boolean
  pageSize?: number
  /** The field above the table. Its text filters the rows here, unless the caller already did (see filterFn). */
  search?: { value: string; onChange: (value: string) => void; placeholder: string }
  /** More controls next to the search field. */
  filters?: ReactNode
  /** What one row is, for the count under the table. */
  noun?: string
  rowClassName?: (row: T) => string | undefined
  getRowId?: (row: T, index: number) => string
  onRowClick?: (row: T) => void
  /** Shown instead of the table on phones. */
  renderCard?: (row: T) => ReactNode
}

/** The numbers to offer: the ends, the open page and its neighbours. A gap stands for the rest. */
function pageNumbers(current: number, count: number): (number | "gap")[] {
  const near = [...new Set([1, current - 1, current, current + 1, count])].filter((page) => page >= 1 && page <= count).sort((a, b) => a - b)
  return near.flatMap((page, i) => {
    const skipped = page - (near[i - 1] ?? page - 1)
    return skipped === 2 ? [page - 1, page] : skipped > 2 ? ["gap" as const, page] : [page]
  })
}

export function DataTable<T>({
  columns,
  data,
  filterFn,
  emptyTitle = "Nothing here yet",
  emptyDescription,
  loading,
  pageSize = 10,
  search,
  filters,
  noun = "row",
  rowClassName,
  getRowId,
  onRowClick,
  renderCard,
}: DataTableProps<T>) {
  const query = search?.value ?? ""
  const globalFilter = filterFn ? query : ""
  const [sorting, setSorting] = useState<SortingState>([])
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize })

  useEffect(() => setPagination((p) => ({ ...p, pageSize })), [pageSize])
  useEffect(() => setPagination((p) => ({ ...p, pageIndex: 0 })), [query])

  const customFilter: FilterFn<T> = (row, _columnId, value) => {
    const text = String(value ?? "").trim().toLowerCase()
    return !text || !filterFn || filterFn(row.original, text)
  }

  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting, globalFilter, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    globalFilterFn: customFilter,
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })

  const rows = table.getRowModel().rows
  const total = table.getFilteredRowModel().rows.length
  const pageCount = Math.max(1, table.getPageCount())
  const page = pagination.pageIndex + 1
  const first = pagination.pageIndex * pagination.pageSize + 1

  useEffect(() => {
    if (pagination.pageIndex > pageCount - 1) setPagination((p) => ({ ...p, pageIndex: pageCount - 1 }))
  }, [pageCount, pagination.pageIndex])

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-muted-foreground max-sm:hidden">
          <span>Show</span>
          <Select value={String(pagination.pageSize)} onValueChange={(value) => table.setPageSize(Number(value))}>
            <SelectTrigger className="w-18 text-foreground" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span>entries</span>
        </div>
        {(search || filters) && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {filters}
            {search && <SearchInput {...search} />}
          </div>
        )}
      </div>
      {renderCard && rows.length > 0 && (
        <ul className="divide-y rounded-lg border sm:hidden">
          {rows.map((row) => (
            <li key={row.id} className={rowClassName?.(row.original)}>
              {onRowClick ? (
                <button type="button" className="w-full p-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset" onClick={() => onRowClick(row.original)}>
                  {renderCard(row.original)}
                </button>
              ) : (
                <div className="p-3">{renderCard(row.original)}</div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className={cn("overflow-hidden rounded-lg border", renderCard && rows.length > 0 && "hidden sm:block")}>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => {
                  const sortable = header.column.getCanSort()
                  const sorted = header.column.getIsSorted()
                  return (
                    <TableHead key={header.id} className="px-3">
                      {header.isPlaceholder ? null : sortable ? (
                        <button
                          type="button"
                          className="-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === "asc" ? (
                            <ArrowUp className="size-3" />
                          ) : sorted === "desc" ? (
                            <ArrowDown className="size-3" />
                          ) : (
                            <ArrowUpDown className="size-3 opacity-40" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading && !data.length ? (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  {columns.map((_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-full max-w-32" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length ? (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn(onRowClick && "cursor-pointer", rowClassName?.(row.original))}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={
                    onRowClick
                      ? (event) => {
                          // Let buttons, links and menus inside the row work on their own.
                          if ((event.target as HTMLElement).closest("button, a, [role=menuitem], input")) return
                          onRowClick(row.original)
                        }
                      : undefined
                  }
                  onKeyDown={onRowClick ? (event) => event.key === "Enter" && event.target === event.currentTarget && onRowClick(row.original) : undefined}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="px-3 py-2.5 align-middle whitespace-normal">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="h-28 text-center whitespace-normal">
                  <p className="font-medium">{query ? "No results" : emptyTitle}</p>
                  {(query || emptyDescription) && <p className="mt-1 text-muted-foreground">{query ? `Nothing matches “${query}”.` : emptyDescription}</p>}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {total > 0 && (
        <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted-foreground" aria-live="polite">
            {pageCount > 1 ? `Showing ${first} to ${Math.min(first + pagination.pageSize - 1, total)} of ` : ""}
            {total} {noun}
            {total === 1 ? "" : "s"}
          </p>
          {pageCount > 1 && (
            <nav className="flex items-center gap-1" aria-label="Pages">
              <Button variant="outline" size="icon" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()} aria-label="Previous page">
                <ChevronLeft />
              </Button>
              {pageNumbers(page, pageCount).map((number, i) =>
                number === "gap" ? (
                  <span key={`gap-${i}`} className="w-8 text-center text-muted-foreground" aria-hidden>
                    …
                  </span>
                ) : (
                  <Button
                    key={number}
                    variant={number === page ? "default" : "outline"}
                    size="icon"
                    className="tabular-nums"
                    onClick={() => table.setPageIndex(number - 1)}
                    aria-label={`Go to page ${number}`}
                    aria-current={number === page ? "page" : undefined}
                  >
                    {number}
                  </Button>
                ),
              )}
              <Button variant="outline" size="icon" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()} aria-label="Next page">
                <ChevronRight />
              </Button>
            </nav>
          )}
        </div>
      )}
    </div>
  )
}
