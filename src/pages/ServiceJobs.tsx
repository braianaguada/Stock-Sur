import { materialCostLabel, coverageLabel } from "@/features/stock/material-cost-coverage";
import { WorkMaterialsPanel } from "@/features/service-jobs/components/WorkMaterialsPanel";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { EntityDialog } from "@/components/common/EntityDialog";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { DateRangeFields } from "@/components/common/ListFilterDialog";
import { isDateFilter, isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Archive, CheckCircle2, ClipboardList, Edit, ExternalLink, Eye, FilePlus2, Link2, PackageCheck, Plus, RotateCcw, Trash2, Unlink, Wrench } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { DataState } from "@/components/common/DataState";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { CountBadge, InfoBadge, MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { useToast } from "@/hooks/use-toast";
import { formatDateTime } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useServiceJobs } from "@/features/service-jobs/hooks/useServiceJobs";
import { isServiceJobArchived } from "@/features/service-jobs/lib/serviceJobLifecycle";
import { getServiceJobOperationalStats } from "@/features/service-jobs/lib/operationalSummary";
import { DEFAULT_JOB_FORM, DEFAULT_SERVICE_FORM } from "@/features/service-jobs/lib/serviceJobForm";
import { getServiceRemitoTechnicianWarning, isLinkableRemitoForService, summarizeServiceRemitos } from "@/features/service-jobs/lib/serviceRemitos";
import { SERVICE_JOB_PRIORITIES, SERVICE_JOB_STATUSES, SERVICE_STATUSES } from "@/features/service-jobs/types";
import type { LinkableMaterialRemito, ServiceForm, ServiceJobForm, ServiceJobListItem, ServiceRow, ServiceWithTechnicians } from "@/features/service-jobs/types";
import { formatNumber } from "@/features/documents/utils";

const JOB_STATUS_LABEL = {
  OPEN: "Abierto",
  IN_PROGRESS: "En curso",
  ON_HOLD: "Pausado",
  DONE: "Terminado",
  CANCELLED: "Cancelado",
} as const;

const SERVICE_STATUS_LABEL = {
  PENDING: "Pendiente",
  IN_PROGRESS: "En curso",
  DONE: "Terminado",
  CANCELLED: "Cancelado",
} as const;

const PRIORITY_LABEL = {
  LOW: "Baja",
  NORMAL: "Normal",
  HIGH: "Alta",
  URGENT: "Urgente",
} as const;

function toDateTimeInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0, 16);
}

function formatMoney(value: number | string | null | undefined) {
  return `$${(Number(value) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function JobStatusBadge({ status }: { status: ServiceJobListItem["status"] }) {
  const tone = {
    OPEN: "info",
    IN_PROGRESS: "info",
    ON_HOLD: "warning",
    DONE: "success",
    CANCELLED: "muted",
  } as const satisfies Record<ServiceJobListItem["status"], "info" | "warning" | "muted" | "success" | "danger">;
  const statusTone = tone[status];
  return <StatusBadge tone={statusTone}>{JOB_STATUS_LABEL[status]}</StatusBadge>;
}

export default function ServiceJobsPage() {
  const { currentCompany, user, companyRoleCodes, companyPermissionCodes } = useAuth();
  const canViewStockCosts = Boolean(companyRoleCodes?.includes("admin") || companyPermissionCodes?.includes("stock.view"));
  const canReadMaterials = companyRoleCodes?.includes("admin") || (companyPermissionCodes?.includes("customers.view") && companyPermissionCodes?.includes("documents.view"));
  const preferences = tablePreferenceScope("service-jobs", currentCompany?.id, user?.id);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings: companySettings } = useCompanyBrand();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [status, setStatus] = useScopedTablePreference<string>(preferences, "status", "ALL", isOneOf(["ALL", ...SERVICE_JOB_STATUSES]));
  const [priority, setPriority] = useScopedTablePreference<string>(preferences, "priority", "ALL", isOneOf(["ALL", ...SERVICE_JOB_PRIORITIES]));
  const [archivedFilter, setArchivedFilter] = useScopedTablePreference(preferences, "visibility", "active", isOneOf(["active", "archived", "all"] as const));
  const [technicianId, setTechnicianId] = useState("ALL");
  const [from, setFrom] = useScopedTablePreference(preferences, "from", "", isDateFilter);
  const [to, setTo] = useScopedTablePreference(preferences, "to", "", isDateFilter);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(()=>searchParams.get("jobId"));
  const jobFromUrl = searchParams.get("jobId");
  useEffect(()=>{ if(jobFromUrl) setSelectedJobId(jobFromUrl); },[jobFromUrl]);
  const jobDetailRef = useRef<HTMLDivElement>(null);
  const jobListRef = useRef<HTMLDivElement>(null);
  const selectJobDetail = (jobId: string) => {
    setSelectedJobId(jobId);
    const next = new URLSearchParams(searchParams); next.set("jobId",jobId); next.delete("serviceId"); setSearchParams(next,{replace:true});
    requestAnimationFrame(() => {
      jobDetailRef.current?.focus({ preventScroll: true });
      jobDetailRef.current?.scrollIntoView?.({ block: "nearest" });
    });
  };
  const returnToJobs = () => {
    jobListRef.current?.focus({ preventScroll: true });
    jobListRef.current?.scrollIntoView?.({ block: "start" });
  };
  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<ServiceJobListItem | null>(null);
  const [editingService, setEditingService] = useState<ServiceWithTechnicians | null>(null);
  const [jobToDelete, setJobToDelete] = useState<ServiceJobListItem | null>(null);
  const [jobToArchive, setJobToArchive] = useState<ServiceJobListItem | null>(null);
  const [jobToRestore, setJobToRestore] = useState<ServiceJobListItem | null>(null);
  const [serviceToDelete, setServiceToDelete] = useState<ServiceRow | null>(null);
  const [linkingService, setLinkingService] = useState<ServiceWithTechnicians | null>(null);
  const [remitoSearch, setRemitoSearch] = useState("");
  const [unlinkCandidate, setUnlinkCandidate] = useState<{ documentId: string; serviceId: string; label: string } | null>(null);
  const jobBaseline = useRef("");
  const serviceBaseline = useRef("");
  const [discardForm, setDiscardForm] = useState<"job" | "service" | null>(null);
  const [jobForm, setJobForm] = useState<ServiceJobForm>(DEFAULT_JOB_FORM);
  const [serviceForm, setServiceForm] = useState<ServiceForm>(DEFAULT_SERVICE_FORM);

  const {
    customers,
    technicians,
    jobs,
    servicesByJobId,
    linkableRemitos,
    isLoading, isError, refetch, linkableRemitosError, refetchLinkableRemitos,
    saveJobMutation,
    archiveJobMutation,
    restoreJobMutation,
    deleteJobMutation,
    saveServiceMutation,
    deleteServiceMutation,
    createMaterialRemitoMutation,
    linkMaterialRemitoMutation,
    unlinkMaterialRemitoMutation,
  } = useServiceJobs({
    companyId: currentCompany?.id ?? null,
    userId: user?.id,
    canViewStockCosts,
    search: deferredSearch,
    status,
    priority,
    archived: archivedFilter,
    technicianId,
    from,
    to,
    toast,
  });

  useNavigationRisk({ dirty: jobDialogOpen && jobBaseline.current !== JSON.stringify(jobForm), busy: saveJobMutation.isPending, protectReload: true });
  useNavigationRisk({ dirty: serviceDialogOpen && serviceBaseline.current !== JSON.stringify(serviceForm), busy: saveServiceMutation.isPending, protectReload: true });
  const selectedJob = useMemo(() => isError || isLoading ? null : (jobs.find((job) => job.id === selectedJobId) ?? jobs[0] ?? null), [jobs, selectedJobId, isError, isLoading]);
  const selectedServices = useMemo(
    () => (selectedJob ? servicesByJobId.get(selectedJob.id) ?? [] : []),
    [selectedJob, servicesByJobId],
  );
  const operationalStats = useMemo(() => getServiceJobOperationalStats(jobs, servicesByJobId), [jobs, servicesByJobId]);
  const selectedRemitoSummary = useMemo(
    () => summarizeServiceRemitos(selectedServices.flatMap((service) => service.materialRemitos)),
    [selectedServices],
  );
  const serviceIdParam = searchParams.get("serviceId");

  useEffect(() => {
    if (!serviceIdParam) return;
    for (const [jobId, services] of servicesByJobId.entries()) {
      if (services.some((service) => service.id === serviceIdParam)) {
        setSelectedJobId(jobId);
        return;
      }
    }
  }, [serviceIdParam, servicesByJobId]);

  const techniciansById = useMemo(
    () => new Map(technicians.map((technician) => [technician.id, technician])),
    [technicians],
  );

  const selectedJobCustomer = selectedJob?.customer_id
    ? customers.find((customer) => customer.id === selectedJob.customer_id) ?? null
    : null;
  const selectedJobArchived = selectedJob ? isServiceJobArchived(selectedJob) : false;
  const selectedJobHasRegisteredCustomer = Boolean(selectedJobCustomer?.id);
  const hasActiveFilters = Boolean(
    search.trim() || status !== "ALL" || priority !== "ALL" || archivedFilter !== "active" || technicianId !== "ALL" || from || to,
  );

  const clearFilters = () => {
    setSearch("");
    setStatus("ALL");
    setPriority("ALL");
    setArchivedFilter("active");
    setTechnicianId("ALL");
    setFrom("");
    setTo("");
  };

  const filteredLinkableRemitos = useMemo(() => {
    if (!linkingService || !selectedJob) return [];
    const query = remitoSearch.trim().toLowerCase();
    return linkableRemitos
      .filter((remito) =>
        isLinkableRemitoForService(remito, { serviceId: linkingService.id, customerId: selectedJob.customer_id }),
      )
      .filter((remito) => {
        if (!query) return true;
        return [
          formatNumber(remito.document_number, remito.point_of_sale),
          remito.customer_name ?? "",
          remito.status,
          techniciansById.get(remito.technician_id ?? "")?.name ?? "",
        ].join(" ").toLowerCase().includes(query);
      })
      .slice(0, 50);
  }, [linkableRemitos, linkingService, remitoSearch, selectedJob, techniciansById]);

  const openDocument = (documentId: string) => {
    navigate(`/documents?document_id=${documentId}`);
  };

  const openCreateJob = () => {
    setEditingJob(null);
    jobBaseline.current = JSON.stringify(DEFAULT_JOB_FORM);
    setJobForm(DEFAULT_JOB_FORM);
    setJobDialogOpen(true);
  };

  const openEditJob = (job: ServiceJobListItem) => {
    setEditingJob(job);
    const nextForm: ServiceJobForm = {
      title: job.title,
      customer_id: job.customer_id ?? "",
      description: job.description ?? "",
      status: job.status,
      priority: job.priority ?? "NORMAL",
    };
    jobBaseline.current = JSON.stringify(nextForm);
    setJobForm(nextForm);
    setJobDialogOpen(true);
  };

  const openCreateService = () => {
    setEditingService(null);
    serviceBaseline.current = JSON.stringify(DEFAULT_SERVICE_FORM);
    setServiceForm(DEFAULT_SERVICE_FORM);
    setServiceDialogOpen(true);
  };

  const openEditService = (service: ServiceWithTechnicians) => {
    setEditingService(service);
    const nextForm: ServiceForm = {
      title: service.title,
      description: service.description ?? "",
      scheduled_at: toDateTimeInput(service.scheduled_at),
      status: service.status,
      technician_ids: service.technicianIds,
      tasks_performed: service.tasks_performed ?? "",
      notes: service.notes ?? "",
    };
    serviceBaseline.current = JSON.stringify(nextForm);
    setServiceForm(nextForm);
    setServiceDialogOpen(true);
  };

  const requestCloseForm = (type: "job" | "service") => {
    if (type === "job") {
      if (saveJobMutation.isPending) return;
      if (jobBaseline.current !== JSON.stringify(jobForm)) setDiscardForm("job");
      else setJobDialogOpen(false);
    } else {
      if (saveServiceMutation.isPending) return;
      if (serviceBaseline.current !== JSON.stringify(serviceForm)) setDiscardForm("service");
      else setServiceDialogOpen(false);
    }
  };
  const toggleTechnician = (id: string, checked: boolean) => {
    setServiceForm((current) => ({
      ...current,
      technician_ids: checked ? [...current.technician_ids, id] : current.technician_ids.filter((value) => value !== id),
    }));
  };

  const renderJobActions = (job: ServiceJobListItem) => (
    <RowActions>
                          <RowActionButton label="Ver detalle" tone="view" onClick={(event) => { event.stopPropagation(); selectJobDetail(job.id); }}><Eye className="h-4 w-4" /></RowActionButton>
                          <RowActionButton label="Editar" tone="edit" onClick={(event) => { event.stopPropagation(); openEditJob(job); }}><Edit className="h-4 w-4" /></RowActionButton>
                          {job.archived_at ? (
                            <RowActionButton label="Restaurar" tone="success" onClick={(event) => { event.stopPropagation(); setJobToRestore(job); }}><RotateCcw className="h-4 w-4" /></RowActionButton>
                          ) : (
                            <RowActionButton label="Archivar" tone="warning" onClick={(event) => { event.stopPropagation(); setJobToArchive(job); }}><Archive className="h-4 w-4" /></RowActionButton>
                          )}
                          {job.canDelete ? (
                            <RowActionButton label="Eliminar" tone="danger" onClick={(event) => { event.stopPropagation(); setJobToDelete(job); }}><Trash2 className="h-4 w-4" /></RowActionButton>
                          ) : (
                            <TooltipProvider>
                              <Tooltip delayDuration={200}>
                                <TooltipTrigger asChild>
                                  <span onClick={(event) => event.stopPropagation()}>
                                    <RowActionButton label={job.deleteBlockedReason ?? "No se puede eliminar"} tone="muted" disabled><Trash2 className="h-4 w-4" /></RowActionButton>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>{job.deleteBlockedReason}</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </RowActions>
  );

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell">
        {!currentCompany ? <CompanyAccessNotice description="Necesitas una empresa activa para gestionar trabajos y servicios." /> : null}

        <PageHeader
          eyebrow="Trabajos"
          title="Trabajos y servicios"
          actions={<Button onClick={openCreateJob}><Plus className="mr-2 h-4 w-4" /> Nuevo trabajo</Button>}
        />

        {!isError && !isLoading && <MetricGrid>
          <MetricCard label="Trabajos abiertos" value={operationalStats.openJobs} format="plain" helper={`${operationalStats.inProgressJobs} en curso`} icon={<Wrench className="h-5 w-5" />} />
          <MetricCard label="Servicios pendientes" value={operationalStats.pendingServices} format="plain" helper={`${operationalStats.doneServices} realizados`} tone="warning" icon={<ClipboardList className="h-5 w-5" />} />
          <MetricCard label="Trabajos finalizados" value={operationalStats.doneJobs} format="plain" tone="success" icon={<CheckCircle2 className="h-5 w-5" />} />
          {canViewStockCosts&&<MetricCard label="Costo real de remitos neto" value={materialCostLabel(operationalStats.actualMaterialCost)} helper={coverageLabel(operationalStats.actualMaterialCost)+" · Incluye devoluciones vinculadas"} format="plain" tone="info" icon={<PackageCheck className="h-5 w-5" />} />}
        </MetricGrid>}

        <FilterToolbar>
          <div className="w-full md:max-w-sm"><ClearableSearchInput aria-label="Buscar trabajos" placeholder="Buscar trabajo o cliente…" value={search} onValueChange={setSearch} /></div>
          <Select value={archivedFilter} onValueChange={(value) => setArchivedFilter(value as "active" | "archived" | "all")}>
            <SelectTrigger aria-label="Visibilidad" className="w-full md:w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Activos</SelectItem>
              <SelectItem value="archived">Archivados</SelectItem>
              <SelectItem value="all">Todos</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Estado" className="w-full md:w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todos los estados</SelectItem>
              {SERVICE_JOB_STATUSES.map((value) => <SelectItem key={value} value={value}>{JOB_STATUS_LABEL[value]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={technicianId} onValueChange={setTechnicianId}>
            <SelectTrigger aria-label="Técnico" className="w-full md:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todos los tecnicos</SelectItem>
              {technicians.map((technician) => <SelectItem key={technician.id} value={technician.id}>{technician.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger aria-label="Prioridad" className="w-full md:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todas las prioridades</SelectItem>
              {SERVICE_JOB_PRIORITIES.map((value) => <SelectItem key={value} value={value}>{PRIORITY_LABEL[value]}</SelectItem>)}
            </SelectContent>
          </Select>
          <DateRangeFields label="Período" className="w-full sm:w-auto sm:min-w-[18rem]" from={from} to={to} onFromChange={setFrom} onToChange={setTo} />
          {hasActiveFilters ? <Button type="button" variant="ghost" onClick={clearFilters}>Limpiar filtros</Button> : null}
        </FilterToolbar>

        <div className="grid min-w-0 gap-4 grid-cols-1">
          <Card ref={jobListRef} tabIndex={-1} aria-label="Bandeja de trabajos" className="min-w-0 border-border/70 shadow-none scroll-mt-16">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div><CardTitle>Bandeja de trabajos</CardTitle></div>
              <CountBadge>{jobs.length} {jobs.length === 1 ? "registro" : "registros"}</CountBadge>
            </CardHeader>
            <CardContent>
            {isError ? <DataState variant="error" title="No pudimos cargar los trabajos" description="No se pueden confirmar los trabajos ni sus relaciones." actionLabel="Reintentar" onAction={() => { void refetch(); }} /> : isLoading ? (
              <div className="grid gap-3 py-2" aria-label="Cargando trabajos">
                <div className="h-5 w-48 animate-pulse rounded bg-muted" />
                <div className="h-24 animate-pulse rounded-lg border bg-muted/30" />
                <div className="h-24 animate-pulse rounded-lg border bg-muted/30" />
              </div>
            ) : jobs.length === 0 ? (
              <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed bg-muted/15 p-6 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="font-semibold">{hasActiveFilters ? "No hay trabajos que coincidan" : "Todavía no hay trabajos"}</h3>
                    <p className="text-sm text-muted-foreground">
                      {hasActiveFilters ? "Probá con otros criterios o restablecé la vista activa." : "Creá el primer trabajo para empezar a cargar servicios internos."}
                    </p>
                  </div>
                  {hasActiveFilters ? <Button variant="outline" onClick={clearFilters}>Limpiar filtros</Button> : <Button onClick={openCreateJob}><Plus className="mr-2 h-4 w-4" /> Nuevo</Button>}
              </div>
            ) : (
              <>
              <div className="stock-table-cards md:hidden" data-testid="service-job-mobile-list" data-table-id="jobs-list" data-table-pattern="list" data-table-layout="custom-cards">
                {jobs.map((job) => (
                  <article key={job.id} className="stock-table-card min-w-0">
                  <button
                    type="button"
                    aria-pressed={selectedJob?.id === job.id}
                    onClick={() => selectJobDetail(job.id)}
                    className={cn("min-w-0 w-full text-left transition-colors", selectedJob?.id === job.id ? "border-primary/35 bg-primary/5" : "bg-card hover:bg-muted/30")}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words font-semibold">{job.title}</p>
                        <p className="break-words text-sm text-muted-foreground">{job.customers?.name ?? "Sin cliente"}</p>
                      </div>
                      <JobStatusBadge status={job.status} />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                      <span>{job.serviceCount} servicios · {job.pendingServiceCount} pendientes</span>
                      <span className="text-right">{job.remitoCount} remitos</span>
                      <span>{PRIORITY_LABEL[job.priority ?? "NORMAL"]}</span>
                      <span className="break-words text-right">{job.technicianNames.join(", ") || "Sin técnico"}</span>
                    </div>
                  </button>
                  {renderJobActions(job)}
                  </article>
                ))}
              </div>
              <div className="hidden min-w-0 md:block">
              <Table tableId="jobs-list" pattern="list">
                <TableHeader>
                  <TableRow>
                    <TableHead>Trabajo</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Operación</TableHead>
                    <TableHead>Técnicos</TableHead>
                    <TableHead>Última actividad</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((job) => (
                    <TableRow key={job.id} className={cn("cursor-pointer", selectedJob?.id === job.id && "bg-muted/40")} onClick={() => selectJobDetail(job.id)}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="font-medium">{job.title}</div>
                          {job.archived_at ? <InfoBadge>Archivado</InfoBadge> : null}
                        </div>
                        <div className="text-xs text-muted-foreground">Abierto {formatDateTime(job.opened_at)}</div>
                      </TableCell>
                      <TableCell>{job.customers?.name ?? "Sin cliente"}</TableCell>
                      <TableCell><JobStatusBadge status={job.status} /></TableCell>
                      <TableCell>
                        <div className="font-medium">{job.serviceCount} servicios · {job.remitoCount} remitos</div>
                        <div className="text-xs text-muted-foreground">{job.pendingServiceCount} pendientes · {PRIORITY_LABEL[job.priority ?? "NORMAL"]}{canViewStockCosts&&job.actualMaterialCost&&<> · {materialCostLabel(job.actualMaterialCost)}{!job.actualMaterialCost.complete?" (parcial)":""}</>}</div>
                      </TableCell>
                      <TableCell className="max-w-48 break-words">{job.technicianNames.join(", ") || "Sin técnico"}</TableCell>
                      <TableCell>{formatDateTime(job.lastActivityAt ?? job.updated_at)}</TableCell>
                      <TableCell className="text-right">
                        {renderJobActions(job)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
              </>
            )}
            </CardContent>
          </Card>

          <Card
            ref={jobDetailRef}
            tabIndex={-1}
            aria-label="Detalle del trabajo"
            className="min-w-0 self-start border-border/70 shadow-none "
          >
            <CardContent className="p-6 lg:p-7">
            {selectedJob ? (
              <div className="grid gap-4">
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Button type="button" variant="ghost" className="mb-2" onClick={returnToJobs}>Volver al listado</Button>
                    <p className="page-eyebrow">Detalle</p>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h2 className="min-w-0 break-words text-2xl font-bold tracking-tight">{selectedJob.title}</h2>
                      {selectedJobArchived ? <InfoBadge>Archivado</InfoBadge> : null}
                    </div>
                    <p className="break-words text-sm text-muted-foreground">{selectedJob.customers?.name ?? "Sin cliente asociado"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <JobStatusBadge status={selectedJob.status} />
                    {selectedJobArchived ? (
                      <Button size="sm" variant="outline" onClick={() => setJobToRestore(selectedJob)}>
                        <RotateCcw className="mr-2 h-4 w-4" /> Restaurar
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setJobToArchive(selectedJob)}>
                        <Archive className="mr-2 h-4 w-4" /> Archivar
                      </Button>
                    )}
                  </div>
                </div>
                <p className="break-words rounded-xl border bg-muted/20 p-3 text-sm text-muted-foreground">{selectedJob.description || "Sin descripcion cargada."}</p>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-xl border bg-muted/15 p-3">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Servicios</p>
                    <p className="mt-1 text-xl font-bold">{selectedServices.length}</p>
                  </div>
                  <div className="rounded-xl border bg-muted/15 p-3">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Remitos</p>
                    <p className="mt-1 text-xl font-bold">{selectedRemitoSummary.documents}</p>
                  </div>
                  <div className="rounded-xl border bg-muted/15 p-3">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Valor remitos comerciales</p>
                    <p className="mt-1 text-xl font-bold">{formatMoney(selectedRemitoSummary.total)}</p>
                  </div>
                  <div className="rounded-xl border bg-muted/15 p-3">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Servicios terminados</p>
                    <p className="mt-1 text-xl font-bold">{selectedJob.doneServiceCount}</p>
                  </div>
                </div>
                {currentCompany && canReadMaterials && <WorkMaterialsPanel key={selectedJob.id} companyId={currentCompany.id} jobId={selectedJob.id} services={selectedServices}
                  technicians={technicians} pointOfSale={companySettings.default_point_of_sale ?? 1}
                  readonly={selectedJobArchived || selectedJob.status === "DONE" || selectedJob.status === "CANCELLED"} />}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="font-semibold">Servicios</h3>
                  <Button size="sm" onClick={openCreateService} disabled={selectedJobArchived || selectedJob?.status === "DONE" || selectedJob?.status === "CANCELLED"}><Plus className="mr-2 h-4 w-4" /> Agregar servicio</Button>
                </div>
                {selectedJobArchived ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                    Este trabajo esta archivado. Podes restaurarlo para volver a operar sobre sus servicios.
                  </div>
                ) : null}
                <div className="grid gap-3">
                  {selectedServices.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Este trabajo todavia no tiene servicios.</div>
                  ) : selectedServices.map((service) => (
                    <div key={service.id} className="rounded-xl border bg-card/70 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold">{service.title}</div>
                          <div className="text-xs text-muted-foreground">{service.scheduled_at ? formatDateTime(service.scheduled_at) : "Sin fecha programada"}</div>
                        </div>
                        <StatusBadge tone={service.status === "DONE" ? "success" : service.status === "CANCELLED" ? "muted" : "info"}>{SERVICE_STATUS_LABEL[service.status]}</StatusBadge>
                      </div>
                      <p className="mt-2 text-sm text-muted-foreground">{service.description || "Sin descripcion."}</p>
                      <p className="mt-2 text-xs text-muted-foreground">Tecnicos: {service.technicianNames.join(", ") || "sin asignar"}</p>
                      <div className="mt-3 rounded-xl border bg-muted/10 p-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-semibold">Remitos comerciales</p>
                            <p className="text-xs text-muted-foreground">
                              {(() => {
                                const summary = summarizeServiceRemitos(service.materialRemitos);
                                return `${summary.documents} remito(s), ${summary.lineCount} linea(s), valor documento ${formatMoney(summary.total)}`;
                              })()}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                createMaterialRemitoMutation.mutate(
                                  {
                                    service,
                                    customer: selectedJobCustomer,
                                    pointOfSale: companySettings.default_point_of_sale ?? 1,
                                  },
                                  { onSuccess: openDocument },
                                )
                              }
                              disabled={createMaterialRemitoMutation.isPending || selectedJobArchived || selectedJob?.status === "DONE" || selectedJob?.status === "CANCELLED" || !selectedJobHasRegisteredCustomer}
                              title={selectedJobHasRegisteredCustomer ? undefined : "El trabajo necesita un cliente registrado para crear remitos"}
                            >
                              <FilePlus2 className="mr-2 h-4 w-4" /> Crear remito comercial
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => { setLinkingService(service); setRemitoSearch(""); }}
                              disabled={selectedJobArchived || selectedJob?.status === "DONE" || selectedJob?.status === "CANCELLED" || !selectedJobHasRegisteredCustomer}
                              title={selectedJobHasRegisteredCustomer ? undefined : "El trabajo necesita un cliente registrado para vincular remitos"}
                            >
                              <Link2 className="mr-2 h-4 w-4" /> Vincular existente
                            </Button>
                          </div>
                        </div>
                        <div className="mt-3 grid gap-2">
                          {service.materialRemitos.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">Sin remitos vinculados.</div>
                          ) : service.materialRemitos.map((remito) => {
                            const warning = getServiceRemitoTechnicianWarning({
                              serviceTechnicianIds: service.technicianIds,
                              documentTechnicianId: remito.technician_id,
                            });
                            return (
                              <div key={remito.id} className="rounded-lg border bg-card p-3">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="font-mono text-sm font-semibold">{formatNumber(remito.document_number, remito.point_of_sale)}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {remito.status} - {formatDateTime(remito.issue_date)} - {techniciansById.get(remito.technician_id ?? "")?.name ?? "Sin tecnico"} - {remito.lineCount} linea(s) - {formatMoney(remito.total)}
                                    </p>
                                    {warning ? <p className="mt-1 text-xs text-amber-600">{warning}</p> : null}
                                  </div>
                                  <RowActions className="shrink-0">
                                    <RowActionButton label="Ver documento" tone="view" onClick={() => openDocument(remito.id)}><ExternalLink className="h-4 w-4" /></RowActionButton>
                                    <RowActionButton label="Desvincular" tone="muted" onClick={() => setUnlinkCandidate({ documentId: remito.id, serviceId: service.id, label: formatNumber(remito.document_number, remito.point_of_sale) })}><Unlink className="h-4 w-4" /></RowActionButton>
                                  </RowActions>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      <RowActions className="mt-3">
                        <RowActionButton label="Editar servicio" tone="edit" onClick={() => openEditService(service)} disabled={selectedJobArchived || selectedJob?.status === "DONE" || selectedJob?.status === "CANCELLED"}><Edit className="h-4 w-4" /></RowActionButton>
                        <RowActionButton label="Eliminar servicio" tone="danger" onClick={() => setServiceToDelete(service)} disabled={selectedJobArchived || selectedJob?.status === "DONE" || selectedJob?.status === "CANCELLED"}><Trash2 className="h-4 w-4" /></RowActionButton>
                      </RowActions>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Selecciona un trabajo para ver sus servicios.</div>
            )}
            </CardContent>
          </Card>
        </div>
      </PageContainer>

      <EntityDialog open={jobDialogOpen} onOpenChange={open => { if (!open) requestCloseForm("job"); }} title={editingJob ? "Editar trabajo" : "Nuevo trabajo"} busy={saveJobMutation.isPending}
        footer={<><Button variant="outline" disabled={saveJobMutation.isPending} onClick={() => requestCloseForm("job")}>Cancelar</Button><Button onClick={() => saveJobMutation.mutate({ form: jobForm, jobId: editingJob?.id }, { onSuccess: () => setJobDialogOpen(false) })} disabled={saveJobMutation.isPending || !jobForm.title.trim()}>{saveJobMutation.isPending ? "Guardando…" : "Guardar"}</Button></>}
      >
          <fieldset disabled={saveJobMutation.isPending} className="grid min-w-0 gap-3">
            <div className="space-y-1"><Label htmlFor="job-title">Título</Label><Input id="job-title" value={jobForm.title} onChange={(event) => setJobForm((current) => ({ ...current, title: event.target.value }))} /></div>
            <div className="space-y-1">
              <Label htmlFor="job-customer">Cliente</Label>
              <Select value={jobForm.customer_id || "NONE"} onValueChange={(value) => setJobForm((current) => ({ ...current, customer_id: value === "NONE" ? "" : value }))}>
                <SelectTrigger id="job-customer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Sin cliente</SelectItem>
                  {customers.map((customer) => <SelectItem key={customer.id} value={customer.id}>{customer.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="job-status">Estado</Label><Select value={jobForm.status} onValueChange={(value) => setJobForm((current) => ({ ...current, status: value as ServiceJobForm["status"] }))}><SelectTrigger id="job-status"><SelectValue /></SelectTrigger><SelectContent>{SERVICE_JOB_STATUSES.map((value) => <SelectItem key={value} value={value}>{JOB_STATUS_LABEL[value]}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1"><Label htmlFor="job-priority">Prioridad</Label><Select value={jobForm.priority} onValueChange={(value) => setJobForm((current) => ({ ...current, priority: value as ServiceJobForm["priority"] }))}><SelectTrigger id="job-priority"><SelectValue /></SelectTrigger><SelectContent>{SERVICE_JOB_PRIORITIES.map((value) => <SelectItem key={value} value={value}>{PRIORITY_LABEL[value]}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <div className="space-y-1"><Label htmlFor="job-description">Descripción</Label><Textarea id="job-description" value={jobForm.description} onChange={(event) => setJobForm((current) => ({ ...current, description: event.target.value }))} /></div>
          </fieldset>
      </EntityDialog>
      <EntityDialog open={serviceDialogOpen} onOpenChange={open => { if (!open) requestCloseForm("service"); }} title={editingService ? "Editar servicio" : "Agregar servicio"} contentClassName="sm:max-w-2xl" mobileFullScreen busy={saveServiceMutation.isPending}
        footer={<><Button variant="outline" disabled={saveServiceMutation.isPending} onClick={() => requestCloseForm("service")}>Cancelar</Button><Button onClick={() => {
          if (!selectedJob || selectedJobArchived) return;
          saveServiceMutation.mutate({ form: serviceForm, serviceId: editingService?.id, jobId: selectedJob.id }, { onSuccess: () => setServiceDialogOpen(false) });
        }} disabled={saveServiceMutation.isPending || !serviceForm.title.trim() || !selectedJob || selectedJobArchived}>{saveServiceMutation.isPending ? "Guardando…" : "Guardar"}</Button></>}
      >
          <fieldset disabled={saveServiceMutation.isPending} className="grid min-w-0 gap-3">
            <div className="space-y-1"><Label htmlFor="service-title">Título</Label><Input id="service-title" value={serviceForm.title} onChange={(event) => setServiceForm((current) => ({ ...current, title: event.target.value }))} /></div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="service-date">Fecha y hora programada</Label><Input id="service-date" type="datetime-local" value={serviceForm.scheduled_at} onChange={(event) => setServiceForm((current) => ({ ...current, scheduled_at: event.target.value }))} /></div>
              <div className="space-y-1"><Label htmlFor="service-status">Estado</Label><Select value={serviceForm.status} onValueChange={(value) => setServiceForm((current) => ({ ...current, status: value as ServiceForm["status"] }))}><SelectTrigger id="service-status"><SelectValue /></SelectTrigger><SelectContent>{SERVICE_STATUSES.map((value) => <SelectItem key={value} value={value}>{SERVICE_STATUS_LABEL[value]}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <div className="space-y-1"><Label htmlFor="service-description">Descripción</Label><Textarea id="service-description" value={serviceForm.description} onChange={(event) => setServiceForm((current) => ({ ...current, description: event.target.value }))} /></div>
            <div className="space-y-2">
              <Label>Técnicos asignados</Label>
              <div className="grid max-h-44 gap-2 overflow-y-auto rounded-xl border p-3 md:grid-cols-2">
                {technicians.length === 0 ? <p className="text-sm text-muted-foreground">No hay tecnicos cargados.</p> : technicians.map((technician) => (
                  <label key={technician.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={serviceForm.technician_ids.includes(technician.id)} onCheckedChange={(checked) => toggleTechnician(technician.id, checked === true)} />
                    {technician.name}
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1"><Label htmlFor="service-tasks">Tareas realizadas</Label><Textarea id="service-tasks" value={serviceForm.tasks_performed} onChange={(event) => setServiceForm((current) => ({ ...current, tasks_performed: event.target.value }))} /></div>
            <div className="space-y-1"><Label htmlFor="service-notes">Notas</Label><Textarea id="service-notes" value={serviceForm.notes} onChange={(event) => setServiceForm((current) => ({ ...current, notes: event.target.value }))} /></div>
          </fieldset>
      </EntityDialog>

      <ConfirmDeleteDialog
        open={Boolean(jobToArchive)}
        onOpenChange={(open) => { if (!open) setJobToArchive(null); }}
        title="Archivar trabajo"
        tone="neutral"
        description={jobToArchive ? `Este trabajo dejara de aparecer en la vista principal, pero no se borrara su historial.\n\nTrabajo: "${jobToArchive.title}".` : ""}
        confirmLabel={archiveJobMutation.isPending ? "Archivando..." : "Archivar"}
        waitForResult
        isPending={archiveJobMutation.isPending}
        onConfirm={() => { if (jobToArchive && !archiveJobMutation.isPending) archiveJobMutation.mutate(jobToArchive.id, { onSuccess: () => setJobToArchive(null) }); }}
      />
      <ConfirmDeleteDialog
        open={Boolean(jobToRestore)}
        onOpenChange={(open) => { if (!open) setJobToRestore(null); }}
        title="Restaurar trabajo"
        tone="neutral"
        description={jobToRestore ? `El trabajo "${jobToRestore.title}" volvera a la vista activa y podra operarse normalmente.` : ""}
        confirmLabel={restoreJobMutation.isPending ? "Restaurando..." : "Restaurar"}
        waitForResult
        isPending={restoreJobMutation.isPending}
        onConfirm={() => { if (jobToRestore && !restoreJobMutation.isPending) restoreJobMutation.mutate(jobToRestore.id, { onSuccess: () => setJobToRestore(null) }); }}
      />
      <ConfirmDeleteDialog
        open={Boolean(jobToDelete)}
        onOpenChange={(open) => { if (!open) setJobToDelete(null); }}
        title="Eliminar trabajo"
        description={jobToDelete ? `Se eliminara definitivamente "${jobToDelete.title}". Solo se permite porque no tiene servicios ni historial operativo asociado.` : ""}
        waitForResult
        isPending={deleteJobMutation.isPending}
        onConfirm={() => { if (jobToDelete && !deleteJobMutation.isPending) deleteJobMutation.mutate(jobToDelete.id, { onSuccess: () => setJobToDelete(null) }); }}
      />
      <ConfirmDeleteDialog
        open={Boolean(serviceToDelete)}
        onOpenChange={(open) => { if (!open) setServiceToDelete(null); }}
        title="Eliminar servicio"
        description={serviceToDelete ? `Se eliminara "${serviceToDelete.title}".` : ""}
        waitForResult
        isPending={deleteServiceMutation.isPending}
        onConfirm={() => { if (serviceToDelete && !deleteServiceMutation.isPending) deleteServiceMutation.mutate(serviceToDelete.id, { onSuccess: () => setServiceToDelete(null) }); }}
      />
      <ConfirmDeleteDialog open={Boolean(discardForm)} onOpenChange={open => { if (!open) setDiscardForm(null); }} title="¿Descartar cambios?" description="Los datos modificados todavía no se guardaron." confirmLabel="Descartar" cancelLabel="Seguir editando" onConfirm={() => { if (discardForm === "job") setJobDialogOpen(false); if (discardForm === "service") setServiceDialogOpen(false); setDiscardForm(null); }} />
      <ConfirmDeleteDialog open={Boolean(unlinkCandidate)} onOpenChange={open => { if (!open && !unlinkMaterialRemitoMutation.isPending) setUnlinkCandidate(null); }} title="¿Desvincular remito del servicio?" description={`El remito ${unlinkCandidate?.label ?? ""} seguirá existiendo, sin cambiar stock, caja ni cuenta corriente. Solo se quitará su asociación al servicio.`} confirmLabel="Desvincular" waitForResult tone="neutral" isPending={unlinkMaterialRemitoMutation.isPending} onConfirm={() => { if (unlinkCandidate) unlinkMaterialRemitoMutation.mutate(unlinkCandidate, { onSuccess: () => setUnlinkCandidate(null) }); }} />
      <Dialog open={Boolean(linkingService)} onOpenChange={(open) => { if (!open) setLinkingService(null); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Vincular remito existente</DialogTitle>
            <DialogDescription>Selecciona un remito actual de Documentos. No se crean movimientos ni se modifica stock.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <ClearableSearchInput aria-label="Buscar remitos para vincular" value={remitoSearch} onValueChange={setRemitoSearch} placeholder="Buscar número, cliente, estado o técnico…" />
            <div className="max-h-[420px] overflow-y-auto rounded-xl border">
              {linkableRemitosError ? <DataState variant="error" title="No se pudieron cargar los remitos" actionLabel="Reintentar" onAction={() => { void refetchLinkableRemitos(); }} /> : filteredLinkableRemitos.length === 0 ? (
                <div className="p-4 text-sm text-muted-foreground">No hay remitos compatibles para mostrar.</div>
              ) : filteredLinkableRemitos.map((remito: LinkableMaterialRemito) => {
                const warning = linkingService ? getServiceRemitoTechnicianWarning({
                  serviceTechnicianIds: linkingService.technicianIds,
                  documentTechnicianId: remito.technician_id,
                }) : null;
                return (
                  <div key={remito.id} className="flex flex-col gap-3 border-b p-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold">{formatNumber(remito.document_number, remito.point_of_sale)}</p>
                      <p className="text-xs text-muted-foreground">
                        {remito.status} - {formatDateTime(remito.issue_date)} - {remito.customer_name ?? "Sin cliente"} - {techniciansById.get(remito.technician_id ?? "")?.name ?? "Sin tecnico"} - {formatMoney(remito.total)}
                      </p>
                      {warning ? <p className="mt-1 text-xs text-amber-600">{warning}</p> : null}
                      {remito.service_id === linkingService?.id ? <InfoBadge className="mt-2">Ya vinculado</InfoBadge> : null}
                    </div>
                    <Button
                      size="sm"
                      disabled={!linkingService || remito.service_id === linkingService?.id || linkMaterialRemitoMutation.isPending}
                      onClick={() => {
                        if (!linkingService) return;
                        linkMaterialRemitoMutation.mutate(
                          { documentId: remito.id, serviceId: linkingService.id, customerId: selectedJob?.customer_id ?? "" },
                          { onSuccess: () => setLinkingService(null) },
                        );
                      }}
                    >
                      Vincular
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLinkingService(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
