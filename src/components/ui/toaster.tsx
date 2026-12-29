import { AlertCircle, AlertTriangle, CheckCircle2, Info, LoaderCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from "@/components/ui/toast";

const icons = {
  default: <Info className="h-5 w-5 text-muted-foreground" aria-hidden="true" />,
  success: <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />,
  warning: <AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />,
  info: <Info className="h-5 w-5 text-info" aria-hidden="true" />,
  loading: <LoaderCircle className="h-5 w-5 animate-spin text-info motion-reduce:animate-none" aria-hidden="true" />,
  destructive: <AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />,
};

export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider duration={5000} label="Aviso">
      {toasts.map(({ id, title, description, action, variant = "default", duration, ...props }) => (
        <Toast
          key={id}
          variant={variant}
          duration={duration ?? (variant === "loading" ? Infinity : variant === "destructive" ? 10000 : undefined)}
          {...props}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span className="mt-0.5 shrink-0">{icons[variant ?? "default"]}</span>
            <div className="grid min-w-0 flex-1 gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && <ToastDescription>{description}</ToastDescription>}
              {action ? <div className="mt-2 flex">{action}</div> : null}
            </div>
          </div>
          <ToastClose />
        </Toast>
      ))}
      <ToastViewport label="Notificaciones ({hotkey})" />
    </ToastProvider>
  );
}
