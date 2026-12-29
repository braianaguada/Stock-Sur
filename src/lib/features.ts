export const billingFeatureEnabled = import.meta.env.VITE_ENABLE_BILLING === "true";

// Historical fiscal records may be visible, but the new direct provider is not released.
export const billingDirectOperationsEnabled = billingFeatureEnabled && import.meta.env.VITE_ENABLE_ARCA_HOMO === "true";

export const arcaPadronHomologationEnabled = import.meta.env.VITE_ENABLE_ARCA_PADRON === "true";

export const arcaStandardAHomologationEnabled = billingDirectOperationsEnabled && arcaPadronHomologationEnabled && import.meta.env.VITE_ENABLE_ARCA_A_HOMO === "true";
