import * as React from 'react';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import { Skeleton } from '@/src/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/src/components/ui/table';
import { Pagination } from './pagination';
import { cn } from '@/src/lib/utils';

export interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  toolbar?: React.ReactNode;
  enableColumnToggle?: boolean;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange: (pageSize: number) => void;
  };
}

export function DataTable<TData, TValue>({
  columns,
  data,
  loading = false,
  emptyTitle = '暂无数据',
  emptyDescription = '尝试调整筛选条件或新增记录',
  toolbar,
  enableColumnToggle = false,
  pagination,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [showColMenu, setShowColMenu] = React.useState(false);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="rounded-lg border border-border bg-card">
      {toolbar || enableColumnToggle ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">{toolbar}</div>
          {enableColumnToggle ? (
            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowColMenu((prev) => !prev)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                列显示
              </Button>
              {showColMenu ? (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setShowColMenu(false)}
                  />
                  <div className="absolute right-0 top-full z-30 mt-1.5 w-44 rounded-md border border-border bg-popover p-2 shadow-lg">
                    <div className="mb-1.5 px-2 text-xs font-medium text-muted-foreground">
                      切换可见列
                    </div>
                    {table
                      .getAllLeafColumns()
                      .filter((col) => col.getCanHide())
                      .map((col) => {
                        const headerLabel =
                          typeof col.columnDef.header === 'string'
                            ? col.columnDef.header
                            : col.id;
                        return (
                          <div
                            key={col.id}
                            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
                            onClick={() => col.toggleVisibility(!col.getIsVisible())}
                          >
                            <Checkbox
                              checked={col.getIsVisible()}
                              onCheckedChange={(checked) => col.toggleVisibility(checked)}
                            />
                            <span className="truncate">{headerLabel}</span>
                          </div>
                        );
                      })}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {headerGroup.headers.map((header) => {
                const canSort = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                return (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sorted === 'asc' ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : sorted === 'desc' ? (
                          <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40" />
                        )}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: 5 }).map((_, idx) => (
              <TableRow key={idx}>
                {columns.map((_col, colIdx) => (
                  <TableCell key={colIdx}>
                    <Skeleton className={cn('h-4', colIdx === 0 ? 'w-20' : 'w-full max-w-[140px]')} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : table.getRowModel().rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={columns.length} className="h-44 text-center">
                <div className="flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
                  <Inbox className="h-7 w-7 opacity-40" />
                  <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
                  <p className="text-xs">{emptyDescription}</p>
                </div>
              </TableCell>
            </TableRow>
          ) : (
            table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {pagination ? <Pagination {...pagination} /> : null}
    </div>
  );
}
