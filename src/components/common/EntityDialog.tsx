import { useRef, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type EntityDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  contentClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  mobileFullScreen?: boolean;
  busy?: boolean;
  focusHeading?: boolean;
  onReturnFocus?: () => void;
};

export function EntityDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  contentClassName,
  headerClassName,
  bodyClassName,
  mobileFullScreen = false,
  busy = false,
  focusHeading = false,
  onReturnFocus,
}: EntityDialogProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent
        variant="form"
        className={cn("flex max-h-[min(92dvh,900px)] flex-col gap-0 overflow-hidden", mobileFullScreen && "max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0", contentClassName)}
        aria-busy={busy || undefined}
        onOpenAutoFocus={focusHeading ? event => { event.preventDefault(); titleRef.current?.focus({ preventScroll: true }); } : undefined}
        onCloseAutoFocus={onReturnFocus ? event => { event.preventDefault(); onReturnFocus(); } : undefined}
      >
        <DialogHeader className={cn("shrink-0 border-b border-border pb-4 pr-10", headerClassName)}>
          <DialogTitle ref={titleRef} tabIndex={focusHeading ? -1 : undefined} className={focusHeading ? "focus:outline-none" : undefined}>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : "sr-only"}>
            {description ?? `Información y acciones de ${title}.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className={cn("-mx-1 px-1 py-4 [&_input:not([type=checkbox]):not([type=radio])]:min-h-11 [&_[role=combobox]]:min-h-11 sm:[&_input:not([type=checkbox]):not([type=radio])]:min-h-10 sm:[&_[role=combobox]]:min-h-10", bodyClassName)}>{children}</DialogBody>
        {footer ? <DialogFooter className="shrink-0 border-t border-border pt-4">{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
