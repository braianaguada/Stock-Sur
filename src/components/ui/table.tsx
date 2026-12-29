import * as React from "react";

import { cn } from "@/lib/utils";

export type TablePattern = "list" | "ledger" | "editor" | "import" | "preview";

type TableProps = React.HTMLAttributes<HTMLTableElement> & {
  tableId?: string; pattern?: TablePattern; scrollContainerClassName?: string; keyboardScroll?: boolean;
};
const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, tableId, pattern = "list", scrollContainerClassName, keyboardScroll = true, ...props }, ref) => (
    <div className={cn("table-scroll-surface relative min-w-0 w-full max-w-full overflow-auto overscroll-x-contain rounded-md", keyboardScroll && "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", scrollContainerClassName)} tabIndex={keyboardScroll ? 0 : undefined} aria-labelledby={keyboardScroll ? props["aria-labelledby"] : undefined} aria-label={keyboardScroll && !props["aria-labelledby"] ? "Tabla desplazable" : undefined} role={keyboardScroll ? "region" : undefined}>
      <table ref={ref} data-table-id={tableId} data-table-pattern={pattern} className={cn("stock-ui-table w-full caption-bottom text-[13px]", className)} {...props} />
    </div>
  ),
);
Table.displayName = "Table";

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn("bg-[hsl(var(--panel))] [&_tr]:border-b [&_tr]:border-border/45", className)} {...props} />
  ),
);
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} />
  ),
);
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tfoot ref={ref} className={cn("border-t border-border/45 bg-muted/35 font-medium [&>tr]:last:border-b-0", className)} {...props} />
  ),
);
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn("border-b border-border/45 transition-[background-color,border-color,box-shadow] duration-150 ease-out data-[state=selected]:bg-muted/55 hover:bg-[hsl(var(--hover))]/72 motion-reduce:transition-none", className)}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <th
      ref={ref}
      scope="col"
      className={cn(
        "h-[var(--table-head-height)] px-3 text-left align-middle text-xs font-semibold leading-4 text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  ),
);
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td ref={ref} className={cn("h-[var(--table-row-comfortable)] px-3 py-2 align-middle [&:has([role=checkbox])]:pr-0", className)} {...props} />
  ),
);
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  ({ className, ...props }, ref) => (
    <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
  ),
);
TableCaption.displayName = "TableCaption";

export { Table, TableHeader, TableBody, TableHead, TableRow, TableCell };
