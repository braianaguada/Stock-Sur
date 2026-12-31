export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      list_document_salespeople: { Args: { p_company_id: string }; Returns: { id: string; name: string }[] };
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      cash_adjustments: {
        Row: {
          adjustment_kind: string
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string
          id: string
          notes: string | null
          occurred_at: string
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          signed_amount: number
          updated_at: string
        }
        Insert: {
          adjustment_kind?: string
          amount_total: number
          business_date: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          closure_id?: string | null
          company_id: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          customer_name_snapshot?: string | null
          document_id: string
          id?: string
          notes?: string | null
          occurred_at?: string
          payment_method?: Database["public"]["Enums"]["cash_payment_method"]
          signed_amount: number
          updated_at?: string
        }
        Update: {
          adjustment_kind?: string
          amount_total?: number
          business_date?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          closure_id?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          customer_name_snapshot?: string | null
          document_id?: string
          id?: string
          notes?: string | null
          occurred_at?: string
          payment_method?: Database["public"]["Enums"]["cash_payment_method"]
          signed_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_adjustments_closure_id_fkey"
            columns: ["closure_id"]
            isOneToOne: false
            referencedRelation: "cash_closures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_adjustments_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_adjustments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_adjustments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_closures: {
        Row: {
          business_date: string
          cash_difference: number | null
          closed_at: string | null
          company_id: string
          counted_cash_total: number | null
          counted_point_total: number | null
          counted_transfer_total: number | null
          created_at: string
          created_by: string
          expected_account_expenses_total: number
          expected_account_sales_total: number
          expected_cash_facturable_total: number
          expected_cash_remito_total: number
          expected_cash_expenses_total: number
          expected_cash_sales_total: number
          expected_cash_to_render: number
          expected_non_cash_total: number
          expected_point_sales_total: number
          expected_sales_total: number
          expected_services_remito_total: number
          expected_transfer_sales_total: number
          id: string
          notes: string | null
          point_difference: number | null
          responsible_id: string
          status: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference: number | null
          updated_at: string
        }
        Insert: {
          business_date: string
          cash_difference?: number | null
          closed_at?: string | null
          company_id: string
          counted_cash_total?: number | null
          counted_point_total?: number | null
          counted_transfer_total?: number | null
          created_at?: string
          created_by?: string
          expected_account_expenses_total?: number
          expected_account_sales_total?: number
          expected_cash_facturable_total?: number
          expected_cash_remito_total?: number
          expected_cash_expenses_total?: number
          expected_cash_sales_total?: number
          expected_cash_to_render?: number
          expected_non_cash_total?: number
          expected_point_sales_total?: number
          expected_sales_total?: number
          expected_services_remito_total?: number
          expected_transfer_sales_total?: number
          id?: string
          notes?: string | null
          point_difference?: number | null
          responsible_id?: string
          status?: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference?: number | null
          updated_at?: string
        }
        Update: {
          business_date?: string
          cash_difference?: number | null
          closed_at?: string | null
          company_id?: string
          counted_cash_total?: number | null
          counted_point_total?: number | null
          counted_transfer_total?: number | null
          created_at?: string
          created_by?: string
          expected_account_expenses_total?: number
          expected_account_sales_total?: number
          expected_cash_facturable_total?: number
          expected_cash_remito_total?: number
          expected_cash_expenses_total?: number
          expected_cash_sales_total?: number
          expected_cash_to_render?: number
          expected_non_cash_total?: number
          expected_point_sales_total?: number
          expected_sales_total?: number
          expected_services_remito_total?: number
          expected_transfer_sales_total?: number
          id?: string
          notes?: string | null
          point_difference?: number | null
          responsible_id?: string
          status?: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_closures_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_events: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          entity_id: string
          entity_type: Database["public"]["Enums"]["cash_event_entity_type"]
          event_type: string
          id: string
          payload: Json | null
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string
          entity_id: string
          entity_type: Database["public"]["Enums"]["cash_event_entity_type"]
          event_type: string
          id?: string
          payload?: Json | null
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          entity_id?: string
          entity_type?: Database["public"]["Enums"]["cash_event_entity_type"]
          event_type?: string
          id?: string
          payload?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_expenses: {
        Row: {
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          category: string
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          description: string
          expense_kind: Database["public"]["Enums"]["cash_expense_kind"]
          has_receipt: boolean
          id: string
          notes: string | null
          receipt_reference: string | null
          spent_at: string
          updated_at: string
        }
        Insert: {
          amount_total: number
          business_date?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          category?: string
          closure_id?: string | null
          company_id: string
          created_at?: string
          created_by?: string
          description: string
          expense_kind?: Database["public"]["Enums"]["cash_expense_kind"]
          has_receipt?: boolean
          id?: string
          notes?: string | null
          receipt_reference?: string | null
          spent_at?: string
          updated_at?: string
        }
        Update: {
          amount_total?: number
          business_date?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          category?: string
          closure_id?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          description?: string
          expense_kind?: Database["public"]["Enums"]["cash_expense_kind"]
          has_receipt?: boolean
          id?: string
          notes?: string | null
          receipt_reference?: string | null
          spent_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_expenses_closure_id_fkey"
            columns: ["closure_id"]
            isOneToOne: false
            referencedRelation: "cash_closures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_expenses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_sales: {
        Row: {
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string | null
          id: string
          notes: string | null
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          receipt_kind: Database["public"]["Enums"]["cash_receipt_kind"]
          receipt_reference: string | null
          sold_at: string
          status: Database["public"]["Enums"]["cash_sale_status"]
          updated_at: string
        }
        Insert: {
          amount_total: number
          business_date?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          closure_id?: string | null
          company_id: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          customer_name_snapshot?: string | null
          document_id?: string | null
          id?: string
          notes?: string | null
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          receipt_kind?: Database["public"]["Enums"]["cash_receipt_kind"]
          receipt_reference?: string | null
          sold_at?: string
          status?: Database["public"]["Enums"]["cash_sale_status"]
          updated_at?: string
        }
        Update: {
          amount_total?: number
          business_date?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          closure_id?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          customer_name_snapshot?: string | null
          document_id?: string | null
          id?: string
          notes?: string | null
          payment_method?: Database["public"]["Enums"]["cash_payment_method"]
          receipt_kind?: Database["public"]["Enums"]["cash_receipt_kind"]
          receipt_reference?: string | null
          sold_at?: string
          status?: Database["public"]["Enums"]["cash_sale_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_sales_closure_id_fkey"
            columns: ["closure_id"]
            isOneToOne: false
            referencedRelation: "cash_closures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_sales_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_sales_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      product_combo_lines: {
        Row: {
          combo_id: string
          created_at: string
          id: string
          item_id: string
          line_order: number
          notes: string | null
          quantity: number
        }
        Insert: {
          combo_id: string
          created_at?: string
          id?: string
          item_id: string
          line_order?: number
          notes?: string | null
          quantity: number
        }
        Update: {
          combo_id?: string
          created_at?: string
          id?: string
          item_id?: string
          line_order?: number
          notes?: string | null
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_combo_lines_combo_id_fkey"
            columns: ["combo_id"]
            isOneToOne: false
            referencedRelation: "product_combos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_combo_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      product_combos: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_combos_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          slug: string
          status: Database["public"]["Enums"]["company_status"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          slug: string
          status?: Database["public"]["Enums"]["company_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          slug?: string
          status?: Database["public"]["Enums"]["company_status"]
          updated_at?: string
        }
        Relationships: []
      }
      company_settings: {
        Row: {
          accent_color: string
          address: string | null
          allow_issue_remitos_without_stock: boolean
          auto_close_cash_enabled: boolean
          auto_close_cash_time: string | null
          app_name: string
          company_id: string
          created_at: string
          default_point_of_sale: number
          document_footer: string | null
          document_tagline: string | null
          email: string | null
          id: number
          legal_name: string | null
          logo_url: string | null
          phone: string | null
          price_rounding_enabled: boolean
          price_rounding_increment: number | null
          quick_price_floating_enabled: boolean
          primary_color: string
          secondary_color: string
          tax_id: string | null
          updated_at: string
          whatsapp: string | null
        }
        Insert: {
          accent_color?: string
          address?: string | null
          allow_issue_remitos_without_stock?: boolean
          auto_close_cash_enabled?: boolean
          auto_close_cash_time?: string | null
          app_name?: string
          company_id: string
          created_at?: string
          default_point_of_sale?: number
          document_footer?: string | null
          document_tagline?: string | null
          email?: string | null
          id?: number
          legal_name?: string | null
          logo_url?: string | null
          phone?: string | null
          price_rounding_enabled?: boolean
          price_rounding_increment?: number | null
          quick_price_floating_enabled?: boolean
          primary_color?: string
          secondary_color?: string
          tax_id?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          accent_color?: string
          address?: string | null
          allow_issue_remitos_without_stock?: boolean
          auto_close_cash_enabled?: boolean
          auto_close_cash_time?: string | null
          app_name?: string
          company_id?: string
          created_at?: string
          default_point_of_sale?: number
          document_footer?: string | null
          document_tagline?: string | null
          email?: string | null
          id?: number
          legal_name?: string | null
          logo_url?: string | null
          phone?: string | null
          price_rounding_enabled?: boolean
          price_rounding_increment?: number | null
          quick_price_floating_enabled?: boolean
          primary_color?: string
          secondary_color?: string
          tax_id?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_settings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_user_permissions: {
        Row: {
          company_user_id: string
          created_at: string
          effect: Database["public"]["Enums"]["permission_effect"]
          id: string
          permission_id: string
        }
        Insert: {
          company_user_id: string
          created_at?: string
          effect: Database["public"]["Enums"]["permission_effect"]
          id?: string
          permission_id: string
        }
        Update: {
          company_user_id?: string
          created_at?: string
          effect?: Database["public"]["Enums"]["permission_effect"]
          id?: string
          permission_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_user_permissions_company_user_id_fkey"
            columns: ["company_user_id"]
            isOneToOne: false
            referencedRelation: "company_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_user_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
        ]
      }
      company_user_roles: {
        Row: {
          company_user_id: string
          created_at: string
          role_id: string
        }
        Insert: {
          company_user_id: string
          created_at?: string
          role_id: string
        }
        Update: {
          company_user_id?: string
          created_at?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_user_roles_company_user_id_fkey"
            columns: ["company_user_id"]
            isOneToOne: false
            referencedRelation: "company_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_users: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          status: Database["public"]["Enums"]["company_user_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          status?: Database["public"]["Enums"]["company_user_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          status?: Database["public"]["Enums"]["company_user_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_users_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          account_due_days: number
          company_id: string
          created_at: string
          created_by: string | null
          cuit: string | null
          email: string | null
          id: string
          is_occasional: boolean
          name: string
          phone: string | null
        }
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          account_due_days?: number
          company_id: string
          created_at?: string
          created_by?: string | null
          cuit?: string | null
          email?: string | null
          id?: string
          is_occasional?: boolean
          name: string
          phone?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          account_due_days?: number
          company_id?: string
          created_at?: string
          created_by?: string | null
          cuit?: string | null
          email?: string | null
          id?: string
          is_occasional?: boolean
          name?: string
          phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_fiscal_profiles: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          customer_id: string
          fiscal_address: string | null
          id: string
          legal_name: string
          tax_condition: string | null
          tax_id: string
          updated_at: string
          updated_by: string | null
          validated_at: string | null
          validation_error: string | null
          validation_snapshot: Json | null
          validation_source: string | null
          validation_status: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          fiscal_address?: string | null
          id?: string
          legal_name: string
          tax_condition?: string | null
          tax_id: string
          updated_at?: string
          updated_by?: string | null
          validated_at?: string | null
          validation_error?: string | null
          validation_snapshot?: Json | null
          validation_source?: string | null
          validation_status?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          fiscal_address?: string | null
          id?: string
          legal_name?: string
          tax_condition?: string | null
          tax_id?: string
          updated_at?: string
          updated_by?: string | null
          validated_at?: string | null
          validation_error?: string | null
          validation_snapshot?: Json | null
          validation_source?: string | null
          validation_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_fiscal_profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_fiscal_profiles_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      technicians: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "technicians_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      document_events: {
        Row: {
          created_at: string
          created_by: string
          document_id: string
          event_type: string
          id: string
          payload: Json | null
        }
        Insert: {
          created_at?: string
          created_by?: string
          document_id: string
          event_type: string
          id?: string
          payload?: Json | null
        }
        Update: {
          created_at?: string
          created_by?: string
          document_id?: string
          event_type?: string
          id?: string
          payload?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "document_events_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      document_lines: {
        Row: {
          base_cost_snapshot: number | null
          created_at: string
          created_by: string
          description: string
          discount_pct: number
          document_id: string
          id: string
          item_id: string | null
          line_order: number
          line_total: number
          list_flete_pct_snapshot: number | null
          list_impuesto_pct_snapshot: number | null
          list_utilidad_pct_snapshot: number | null
          manual_margin_pct: number | null
          price_overridden_at: string | null
          price_overridden_by: string | null
          pricing_mode: string
          quantity: number
          sku_snapshot: string | null
          suggested_unit_price: number
          tax_pct: number
          unit: string | null
          unit_price: number
          updated_at: string
        }
        Insert: {
          base_cost_snapshot?: number | null
          created_at?: string
          created_by?: string
          description: string
          discount_pct?: number
          document_id: string
          id?: string
          item_id?: string | null
          line_order?: number
          line_total?: number
          list_flete_pct_snapshot?: number | null
          list_impuesto_pct_snapshot?: number | null
          list_utilidad_pct_snapshot?: number | null
          manual_margin_pct?: number | null
          price_overridden_at?: string | null
          price_overridden_by?: string | null
          pricing_mode?: string
          quantity?: number
          sku_snapshot?: string | null
          suggested_unit_price?: number
          tax_pct?: number
          unit?: string | null
          unit_price?: number
          updated_at?: string
        }
        Update: {
          base_cost_snapshot?: number | null
          created_at?: string
          created_by?: string
          description?: string
          discount_pct?: number
          document_id?: string
          id?: string
          item_id?: string | null
          line_order?: number
          line_total?: number
          list_flete_pct_snapshot?: number | null
          list_impuesto_pct_snapshot?: number | null
          list_utilidad_pct_snapshot?: number | null
          manual_margin_pct?: number | null
          price_overridden_at?: string | null
          price_overridden_by?: string | null
          pricing_mode?: string
          quantity?: number
          sku_snapshot?: string | null
          suggested_unit_price?: number
          tax_pct?: number
          unit?: string | null
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_lines_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      document_sequences: {
        Row: {
          company_id: string
          doc_type: Database["public"]["Enums"]["document_type"]
          id: string
          last_number: number
          point_of_sale: number
          updated_at: string
        }
        Insert: {
          company_id: string
          doc_type: Database["public"]["Enums"]["document_type"]
          id?: string
          last_number?: number
          point_of_sale?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          doc_type?: Database["public"]["Enums"]["document_type"]
          id?: string
          last_number?: number
          point_of_sale?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_sequences_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_follow_ups: {
        Row: {
          company_id: string
          contact_count: number
          created_at: string
          created_by: string
          document_id: string
          id: string
          last_contacted_at: string | null
          next_contact_on: string | null
          notes: string | null
          priority: string
          updated_at: string
          updated_by: string
        }
        Insert: {
          company_id: string
          contact_count?: number
          created_at?: string
          created_by?: string
          document_id: string
          id?: string
          last_contacted_at?: string | null
          next_contact_on?: string | null
          notes?: string | null
          priority?: string
          updated_at?: string
          updated_by?: string
        }
        Update: {
          company_id?: string
          contact_count?: number
          created_at?: string
          created_by?: string
          document_id?: string
          id?: string
          last_contacted_at?: string | null
          next_contact_on?: string | null
          notes?: string | null
          priority?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_follow_ups_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_follow_ups_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      document_share_links: {
        Row: {
          id: string
          company_id: string
          document_id: string
          token: string
          enabled: boolean
          expires_at: string | null
          created_by: string
          created_at: string
          last_accessed_at: string | null
        }
        Insert: {
          id?: string
          company_id: string
          document_id: string
          token: string
          enabled?: boolean
          expires_at?: string | null
          created_by: string
          created_at?: string
          last_accessed_at?: string | null
        }
        Update: {
          id?: string
          company_id?: string
          document_id?: string
          token?: string
          enabled?: boolean
          expires_at?: string | null
          created_by?: string
          created_at?: string
          last_accessed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "document_share_links_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_share_links_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_account_entries: {
        Row: {
          id: string
          company_id: string
          customer_id: string
          entry_type: Database["public"]["Enums"]["customer_account_entry_type"]
          origin_type: Database["public"]["Enums"]["customer_account_origin_type"]
          origin_id: string
          document_id: string | null
          cash_sale_id: string | null
          amount: number
          currency: string
          business_date: string
          description: string
          notes: string | null
          metadata: Json
          created_by: string
          created_at: string
        }
        Insert: {
          id?: string
          company_id: string
          customer_id: string
          entry_type: Database["public"]["Enums"]["customer_account_entry_type"]
          origin_type: Database["public"]["Enums"]["customer_account_origin_type"]
          origin_id: string
          document_id?: string | null
          cash_sale_id?: string | null
          amount: number
          currency?: string
          business_date?: string
          description: string
          notes?: string | null
          metadata?: Json
          created_by?: string
          created_at?: string
        }
        Update: {
          id?: string
          company_id?: string
          customer_id?: string
          entry_type?: Database["public"]["Enums"]["customer_account_entry_type"]
          origin_type?: Database["public"]["Enums"]["customer_account_origin_type"]
          origin_id?: string
          document_id?: string | null
          cash_sale_id?: string | null
          amount?: number
          currency?: string
          business_date?: string
          description?: string
          notes?: string | null
          metadata?: Json
          created_by?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_account_entries_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_account_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_account_entries_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_account_entries_cash_sale_id_fkey"
            columns: ["cash_sale_id"]
            isOneToOne: false
            referencedRelation: "cash_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_kind: Database["public"]["Enums"]["document_customer_kind"]
          customer_name: string | null
          customer_tax_condition: string | null
          customer_tax_id: string | null
          delivery_address: string | null
          discount_total: number
          doc_type: Database["public"]["Enums"]["document_type"]
          document_number: number | null
          external_invoice_number: string | null
          external_invoice_date: string | null
          external_invoice_updated_at: string | null
          external_invoice_updated_by: string | null
          external_invoice_status: "ACTIVE" | "VOIDED" | null
          id: string
          internal_remito_type:
            | Database["public"]["Enums"]["internal_remito_type"]
            | null
          issue_date: string
          notes: string | null
          origin_document_id: string | null
          payment_terms: string | null
          point_of_sale: number
          price_list_id: string | null
          salesperson: string | null
          service_id: string | null
          source_document_id: string | null
          source_document_number_snapshot: string | null
          source_document_type:
            | Database["public"]["Enums"]["document_type"]
            | null
          status: Database["public"]["Enums"]["document_status"]
          subtotal: number
          tax_total: number
          total: number
          updated_at: string
          valid_until: string | null
          technician_id: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          customer_kind?: Database["public"]["Enums"]["document_customer_kind"]
          customer_name?: string | null
          customer_tax_condition?: string | null
          customer_tax_id?: string | null
          delivery_address?: string | null
          discount_total?: number
          doc_type: Database["public"]["Enums"]["document_type"]
          document_number?: number | null
          external_invoice_number?: string | null
          external_invoice_date?: string | null
          external_invoice_updated_at?: string | null
          external_invoice_updated_by?: string | null
          external_invoice_status?: "ACTIVE" | "VOIDED" | null
          id?: string
          internal_remito_type?:
            | Database["public"]["Enums"]["internal_remito_type"]
            | null
          issue_date?: string
          notes?: string | null
          origin_document_id?: string | null
          payment_terms?: string | null
          point_of_sale?: number
          price_list_id?: string | null
          salesperson?: string | null
          service_id?: string | null
          source_document_id?: string | null
          source_document_number_snapshot?: string | null
          source_document_type?:
            | Database["public"]["Enums"]["document_type"]
            | null
          status?: Database["public"]["Enums"]["document_status"]
          subtotal?: number
          tax_total?: number
          total?: number
          updated_at?: string
          valid_until?: string | null
          technician_id?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          customer_kind?: Database["public"]["Enums"]["document_customer_kind"]
          customer_name?: string | null
          customer_tax_condition?: string | null
          customer_tax_id?: string | null
          delivery_address?: string | null
          discount_total?: number
          doc_type?: Database["public"]["Enums"]["document_type"]
          document_number?: number | null
          external_invoice_number?: string | null
          external_invoice_date?: string | null
          external_invoice_updated_at?: string | null
          external_invoice_updated_by?: string | null
          external_invoice_status?: "ACTIVE" | "VOIDED" | null
          id?: string
          internal_remito_type?:
            | Database["public"]["Enums"]["internal_remito_type"]
            | null
          issue_date?: string
          notes?: string | null
          origin_document_id?: string | null
          payment_terms?: string | null
          point_of_sale?: number
          price_list_id?: string | null
          salesperson?: string | null
          service_id?: string | null
          source_document_id?: string | null
          source_document_number_snapshot?: string | null
          source_document_type?:
            | Database["public"]["Enums"]["document_type"]
            | null
          status?: Database["public"]["Enums"]["document_status"]
          subtotal?: number
          tax_total?: number
          total?: number
          updated_at?: string
          valid_until?: string | null
          technician_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "service_job_services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technicians"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_source_document_id_fkey"
            columns: ["source_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      global_user_roles: {
        Row: {
          created_at: string
          role_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          role_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          role_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "global_user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      item_aliases: {
        Row: {
          alias: string
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          supplier_id: string | null
          is_supplier_code: boolean
          item_id: string
        }
        Insert: {
          alias: string
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          supplier_id?: string | null
          is_supplier_code?: boolean
          item_id: string
        }
        Update: {
          alias?: string
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          supplier_id?: string | null
          is_supplier_code?: boolean
          item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_aliases_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_aliases_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          attributes: string | null
          brand: string | null
          category: string | null
          company_id: string
          created_at: string
          created_by: string | null
          supplier_id: string | null
          description: string | null
          technical_notes: string | null
          structured_attributes: Json
          characteristics_v2: Json | null
          legacy_name_before_normalization: string | null
          weight: number | null
          weight_unit: string
          length: number | null
          width: number | null
          height: number | null
          dimension_unit: string
          demand_monthly_estimate: number | null
          demand_profile: Database["public"]["Enums"]["item_demand_profile"]
          id: string
          is_active: boolean
          model: string | null
          name: string
          sku: string
          supplier: string | null
          unit: string
          updated_at: string
        }
        Insert: {
          attributes?: string | null
          brand?: string | null
          category?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          supplier_id?: string | null
          description?: string | null
          technical_notes?: string | null
          structured_attributes?: Json
          characteristics_v2?: Json | null
          legacy_name_before_normalization?: string | null
          weight?: number | null
          weight_unit?: string
          length?: number | null
          width?: number | null
          height?: number | null
          dimension_unit?: string
          demand_monthly_estimate?: number | null
          demand_profile?: Database["public"]["Enums"]["item_demand_profile"]
          id?: string
          is_active?: boolean
          model?: string | null
          name: string
          sku: string
          supplier?: string | null
          unit?: string
          updated_at?: string
        }
        Update: {
          attributes?: string | null
          brand?: string | null
          category?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          supplier_id?: string | null
          description?: string | null
          technical_notes?: string | null
          structured_attributes?: Json
          characteristics_v2?: Json | null
          legacy_name_before_normalization?: string | null
          weight?: number | null
          weight_unit?: string
          length?: number | null
          width?: number | null
          height?: number | null
          dimension_unit?: string
          demand_monthly_estimate?: number | null
          demand_profile?: Database["public"]["Enums"]["item_demand_profile"]
          id?: string
          is_active?: boolean
          model?: string | null
          name?: string
          sku?: string
          supplier?: string | null
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      market_watch_signals: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          currency: string
          id: string
          is_active: boolean
          item_id: string | null
          notes: string | null
          observed_at: string
          observed_price: number | null
          signal_type: string
          source_name: string
          source_url: string
          title: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string
          currency?: string
          id?: string
          is_active?: boolean
          item_id?: string | null
          notes?: string | null
          observed_at?: string
          observed_price?: number | null
          signal_type?: string
          source_name: string
          source_url: string
          title: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          currency?: string
          id?: string
          is_active?: boolean
          item_id?: string | null
          notes?: string | null
          observed_at?: string
          observed_price?: number | null
          signal_type?: string
          source_name?: string
          source_url?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_watch_signals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_watch_signals_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          action: string
          code: string
          created_at: string
          description: string | null
          id: string
          module: string
        }
        Insert: {
          action: string
          code: string
          created_at?: string
          description?: string | null
          id?: string
          module: string
        }
        Update: {
          action?: string
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          module?: string
        }
        Relationships: []
      }
      item_pricing_base: {
        Row: {
          base_cost: number
          cost_known: boolean
          company_id: string
          item_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          base_cost?: number
          cost_known?: boolean
          company_id: string
          item_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          base_cost?: number
          cost_known?: boolean
          company_id?: string
          item_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "item_pricing_base_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_pricing_base_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      item_pricing_base_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          company_id: string
          id: string
          item_id: string
          new_base_cost: number
          previous_base_cost: number
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          company_id: string
          id?: string
          item_id: string
          new_base_cost?: number
          previous_base_cost?: number
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          company_id?: string
          id?: string
          item_id?: string
          new_base_cost?: number
          previous_base_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_pricing_base_history_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_pricing_base_history_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_items: {
        Row: {
          base_cost: number
          calculated_price: number
          company_id: string
          created_at: string
          created_by: string | null
          final_price_override: number | null
          flete_pct: number | null
          impuesto_pct: number | null
          is_active: boolean
          item_id: string
          last_calculated_at: string | null
          last_calculated_by: string | null
          manual_price_enabled: boolean
          manual_price_note: string | null
          manual_price_updated_at: string | null
          manual_price_updated_by: string | null
          needs_recalculation: boolean
          price_list_id: string
          price_override: number | null
          utilidad_pct: number | null
        }
        Insert: {
          base_cost?: number
          calculated_price?: number
          company_id: string
          created_at?: string
          created_by?: string | null
          final_price_override?: number | null
          flete_pct?: number | null
          impuesto_pct?: number | null
          is_active?: boolean
          item_id: string
          last_calculated_at?: string | null
          last_calculated_by?: string | null
          manual_price_enabled?: boolean
          manual_price_note?: string | null
          manual_price_updated_at?: string | null
          manual_price_updated_by?: string | null
          needs_recalculation?: boolean
          price_list_id: string
          price_override?: number | null
          utilidad_pct?: number | null
        }
        Update: {
          base_cost?: number
          calculated_price?: number
          company_id?: string
          created_at?: string
          created_by?: string | null
          final_price_override?: number | null
          flete_pct?: number | null
          impuesto_pct?: number | null
          is_active?: boolean
          item_id?: string
          last_calculated_at?: string | null
          last_calculated_by?: string | null
          manual_price_enabled?: boolean
          manual_price_note?: string | null
          manual_price_updated_at?: string | null
          manual_price_updated_by?: string | null
          needs_recalculation?: boolean
          price_list_id?: string
          price_override?: number | null
          utilidad_pct?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "price_list_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_history: {
        Row: {
          affected_items_count: number
          company_id: string
          created_at: string
          created_by: string | null
          details: Json
          event_type: string
          id: string
          price_list_id: string
        }
        Insert: {
          affected_items_count?: number
          company_id: string
          created_at?: string
          created_by?: string | null
          details?: Json
          event_type: string
          id?: string
          price_list_id: string
        }
        Update: {
          affected_items_count?: number
          company_id?: string
          created_at?: string
          created_by?: string | null
          details?: Json
          event_type?: string
          id?: string
          price_list_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_history_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_history_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_lines: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          currency: string
          currency_detection_source: string | null
          currency_raw: string | null
          id: string
          item_id: string | null
          match_status: Database["public"]["Enums"]["match_status"]
          price: number
          raw_description: string
          supplier_code: string | null
          version_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          currency?: string
          currency_detection_source?: string | null
          currency_raw?: string | null
          id?: string
          item_id?: string | null
          match_status?: Database["public"]["Enums"]["match_status"]
          price: number
          raw_description: string
          supplier_code?: string | null
          version_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          currency_detection_source?: string | null
          currency_raw?: string | null
          id?: string
          item_id?: string | null
          match_status?: Database["public"]["Enums"]["match_status"]
          price?: number
          raw_description?: string
          supplier_code?: string | null
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_lines_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_lines_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "price_list_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_versions: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          original_file_url: string | null
          price_list_id: string
          version_date: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          original_file_url?: string | null
          price_list_id: string
          version_date?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          original_file_url?: string | null
          price_list_id?: string
          version_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_versions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_versions_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      price_lists: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          description: string | null
          flete_pct: number
          id: string
          impuesto_pct: number
          last_recalculated_at: string | null
          last_recalculated_by: string | null
          name: string
          round_mode: string
          round_to: number
          status: string
          supplier_id: string | null
          updated_at: string
          updated_by: string | null
          utilidad_pct: number
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          flete_pct?: number
          id?: string
          impuesto_pct?: number
          last_recalculated_at?: string | null
          last_recalculated_by?: string | null
          name: string
          round_mode?: string
          round_to?: number
          status?: string
          supplier_id?: string | null
          updated_at?: string
          updated_by?: string | null
          utilidad_pct?: number
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          flete_pct?: number
          id?: string
          impuesto_pct?: number
          last_recalculated_at?: string | null
          last_recalculated_by?: string | null
          name?: string
          round_mode?: string
          round_to?: number
          status?: string
          supplier_id?: string | null
          updated_at?: string
          updated_by?: string | null
          utilidad_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "price_lists_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          full_name?: string | null
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      quote_lines: {
        Row: {
          company_id: string
          created_by: string | null
          description: string
          id: string
          item_id: string | null
          quantity: number
          quote_id: string
          subtotal: number
          unit_price: number
        }
        Insert: {
          company_id: string
          created_by?: string | null
          description: string
          id?: string
          item_id?: string | null
          quantity?: number
          quote_id: string
          subtotal?: number
          unit_price?: number
        }
        Update: {
          company_id?: string
          created_by?: string | null
          description?: string
          id?: string
          item_id?: string | null
          quantity?: number
          quote_id?: string
          subtotal?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_lines_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_lines_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_name: string | null
          id: string
          notes: string | null
          quote_number: number
          status: Database["public"]["Enums"]["quote_status"]
          total: number
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string | null
          id?: string
          notes?: string | null
          quote_number?: number
          status?: Database["public"]["Enums"]["quote_status"]
          total?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string | null
          id?: string
          notes?: string | null
          quote_number?: number
          status?: Database["public"]["Enums"]["quote_status"]
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quotes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string
          permission_id: string
          role_id: string
        }
        Insert: {
          created_at?: string
          permission_id: string
          role_id: string
        }
        Update: {
          created_at?: string
          permission_id?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          name: string
          scope: Database["public"]["Enums"]["role_scope"]
        }
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          scope: Database["public"]["Enums"]["role_scope"]
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          scope?: Database["public"]["Enums"]["role_scope"]
        }
        Relationships: []
      }
      stock_movements: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          item_id: string
          notes: string | null
          quantity: number
          unit_cost_ars: number | null
          purchase_supplier: string | null
          cost_document_id: string | null
          cost_is_cancellation: boolean
          reference: string | null
          type: Database["public"]["Enums"]["movement_type"]
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          item_id: string
          notes?: string | null
          quantity: number
          unit_cost_ars?: number | null
          purchase_supplier?: string | null
          cost_document_id?: string | null
          cost_is_cancellation?: boolean
          reference?: string | null
          type: Database["public"]["Enums"]["movement_type"]
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          item_id?: string
          notes?: string | null
          quantity?: number
          unit_cost_ars?: number | null
          purchase_supplier?: string | null
          cost_document_id?: string | null
          cost_is_cancellation?: boolean
          reference?: string | null
          type?: Database["public"]["Enums"]["movement_type"]
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      service_jobs: {
        Row: {
          id: string
          company_id: string
          title: string
          description: string | null
          status: string
          created_by: string | null
          created_at: string
          updated_at: string
          customer_id: string | null
          priority: string | null
          opened_at: string
          closed_at: string | null
          archived_at: string | null
          archived_by: string | null
        }
        Insert: {
          id?: string
          company_id: string
          title: string
          description?: string | null
          status?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
          customer_id?: string | null
          priority?: string | null
          opened_at?: string
          closed_at?: string | null
          archived_at?: string | null
          archived_by?: string | null
        }
        Update: {
          id?: string
          company_id?: string
          title?: string
          description?: string | null
          status?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
          customer_id?: string | null
          priority?: string | null
          opened_at?: string
          closed_at?: string | null
          archived_at?: string | null
          archived_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_jobs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      service_job_services: {
        Row: {
          id: string
          company_id: string
          title: string
          description: string | null
          status: string
          created_by: string | null
          created_at: string
          updated_at: string
          job_id: string
          scheduled_at: string | null
          started_at: string | null
          finished_at: string | null
          tasks_performed: string | null
          notes: string | null
        }
        Insert: {
          id?: string
          company_id: string
          title: string
          description?: string | null
          status?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
          job_id: string
          scheduled_at?: string | null
          started_at?: string | null
          finished_at?: string | null
          tasks_performed?: string | null
          notes?: string | null
        }
        Update: {
          id?: string
          company_id?: string
          title?: string
          description?: string | null
          status?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
          job_id?: string
          scheduled_at?: string | null
          started_at?: string | null
          finished_at?: string | null
          tasks_performed?: string | null
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_job_services_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_job_services_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "service_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      service_job_service_technicians: {
        Row: {
          id: string
          company_id: string
          service_id: string
          technician_id: string
          assigned_at: string
          created_by: string | null
        }
        Insert: {
          id?: string
          company_id: string
          service_id: string
          technician_id: string
          assigned_at?: string
          created_by?: string | null
        }
        Update: {
          id?: string
          company_id?: string
          service_id?: string
          technician_id?: string
          assigned_at?: string
          created_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_job_service_technicians_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_job_service_technicians_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "service_job_services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_job_service_technicians_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technicians"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_catalog_lines: {
        Row: {
          additional_description: string | null
          company_id: string
          cost: number
          content_unit: string | null
          content_value: number | null
          created_at: string
          created_by: string | null
          currency: string
          id: string
          match_status: Database["public"]["Enums"]["match_status"]
          matched_item_id: string | null
          normalized_description: string | null
          package_quantity: number | null
          presentation_raw: string | null
          product_name: string | null
          raw_description: string
          reference_price_basis: string | null
          reference_unit_price: number | null
          row_index: number | null
          semantic_detection: Json
          supplier_catalog_version_id: string
          supplier_code: string | null
          tax_treatment: string
        }
        Insert: {
          additional_description?: string | null
          company_id: string
          cost: number
          content_unit?: string | null
          content_value?: number | null
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          match_status?: Database["public"]["Enums"]["match_status"]
          matched_item_id?: string | null
          normalized_description?: string | null
          package_quantity?: number | null
          presentation_raw?: string | null
          product_name?: string | null
          raw_description: string
          reference_price_basis?: string | null
          reference_unit_price?: number | null
          row_index?: number | null
          semantic_detection?: Json
          supplier_catalog_version_id: string
          supplier_code?: string | null
          tax_treatment?: string
        }
        Update: {
          additional_description?: string | null
          company_id?: string
          cost?: number
          content_unit?: string | null
          content_value?: number | null
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          match_status?: Database["public"]["Enums"]["match_status"]
          matched_item_id?: string | null
          normalized_description?: string | null
          package_quantity?: number | null
          presentation_raw?: string | null
          product_name?: string | null
          raw_description?: string
          reference_price_basis?: string | null
          reference_unit_price?: number | null
          row_index?: number | null
          semantic_detection?: Json
          supplier_catalog_version_id?: string
          supplier_code?: string | null
          tax_treatment?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_catalog_lines_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_lines_matched_item_id_fkey"
            columns: ["matched_item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_lines_supplier_catalog_version_id_fkey"
            columns: ["supplier_catalog_version_id"]
            isOneToOne: false
            referencedRelation: "supplier_catalog_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_catalog_versions: {
        Row: {
          accepted_row_count: number | null
          catalog_id: string
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          imported_at: string
          list_date: string | null
          note: string | null
          currency: string | null
          rejected_row_count: number | null
          supplier_document_id: string
          supplier_id: string
          title: string | null
        }
        Insert: {
          accepted_row_count?: number | null
          catalog_id: string
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          imported_at?: string
          list_date?: string | null
          note?: string | null
          currency?: string | null
          rejected_row_count?: number | null
          supplier_document_id: string
          supplier_id: string
          title?: string | null
        }
        Update: {
          accepted_row_count?: number | null
          catalog_id?: string
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          imported_at?: string
          list_date?: string | null
          note?: string | null
          currency?: string | null
          rejected_row_count?: number | null
          supplier_document_id?: string
          supplier_id?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_catalog_versions_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "supplier_catalogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_versions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_versions_supplier_document_id_fkey"
            columns: ["supplier_document_id"]
            isOneToOne: false
            referencedRelation: "supplier_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_versions_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_catalogs: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          currency: string | null
          id: string
          list_date: string | null
          notes: string | null
          status: string
          supplier_id: string
          title: string
          updated_at: string
          valid_from: string | null
          valid_to: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          id?: string
          list_date?: string | null
          notes?: string | null
          status?: string
          supplier_id: string
          title: string
          updated_at?: string
          valid_from?: string | null
          valid_to?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          id?: string
          list_date?: string | null
          notes?: string | null
          status?: string
          supplier_id?: string
          title?: string
          updated_at?: string
          valid_from?: string | null
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_catalogs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalogs_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_documents: {
        Row: {
          company_id: string
          created_by: string | null
          file_name: string
          file_type: string
          id: string
          notes: string | null
          source_url: string | null
          supplier_id: string
          title: string
          uploaded_at: string
        }
        Insert: {
          company_id: string
          created_by?: string | null
          file_name: string
          file_type: string
          id?: string
          notes?: string | null
          source_url?: string | null
          supplier_id: string
          title: string
          uploaded_at?: string
        }
        Update: {
          company_id?: string
          created_by?: string | null
          file_name?: string
          file_type?: string
          id?: string
          notes?: string | null
          source_url?: string | null
          supplier_id?: string
          title?: string
          uploaded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_documents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_documents_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_import_mappings: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          file_type: string
          id: string
          mapping: Json
          supplier_id: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string
          file_type?: string
          id?: string
          mapping: Json
          supplier_id: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          file_type?: string
          id?: string
          mapping?: Json
          supplier_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_import_mappings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_import_mappings_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          company_id: string
          contact_name: string | null
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          is_active: boolean
          default_currency: string | null
          legal_name: string | null
          name: string
          notes: string | null
          phone: string | null
          tax_id: string | null
          whatsapp: string | null
        }
        Insert: {
          address?: string | null
          company_id: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          default_currency?: string | null
          legal_name?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          tax_id?: string | null
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          company_id?: string
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          default_currency?: string | null
          legal_name?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          tax_id?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      customer_account_summary: {
        Row: {
          company_id: string
          customer_id: string
          balance: number
          movements_count: number
          last_movement_at: string | null
          last_entry_type: "DEBIT" | "CREDIT" | null
          last_origin_type: "DOCUMENT" | "CASH_SALE" | "MANUAL" | null
          last_origin_id: string | null
          last_amount: number | null
        }
        Relationships: []
      }
      customer_account_balances: {
        Row: {
          company_id: string
          customer_id: string
          balance: number
          movements_count: number
          last_movement_at: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      register_customer_account_credit_once: { Args: { p_company_id: string; p_customer_id: string; p_request_id: string; p_amount: number; p_business_date: string; p_description: string; p_notes?: string | null }; Returns: Database["public"]["Tables"]["customer_account_entries"]["Row"] };
      operational_workspace_alerts: { Args: { p_company_id: string }; Returns: Json };
      customer_workspace_page: { Args: { p_company_id: string; p_search?: string; p_state?: string; p_page?: number; p_page_size?: number }; Returns: Json };
      customer_workspace_archive: { Args: { p_company_id: string; p_customer_id: string; p_archive: boolean }; Returns: undefined };
      customer_account_statement_page: { Args: { p_company_id: string; p_customer_id?: string | null; p_from?: string | null; p_to?: string | null; p_status?: string; p_search?: string; p_page?: number; p_page_size?: number }; Returns: Json };
      list_budget_follow_up_agenda: {
        Args: { p_company_id: string; p_search?: string; p_state?: string; p_date_from?: string | null; p_date_to?: string | null; p_page?: number; p_page_size?: number; p_selected_id?: string | null }
        Returns: Json
      }
      save_budget_follow_up: {
        Args: { p_company_id: string; p_document_id: string; p_request_id: string; p_expected_updated_at: string | null; p_priority: string; p_next_contact_on: string | null; p_notes: string | null; p_record_contact: boolean }
        Returns: Json
      }
      budget_follow_up_request_applied: {
        Args: { p_company_id: string; p_document_id: string; p_request_id: string }
        Returns: boolean
      }
      list_item_purchase_price_history: { Args: { p_company_id: string; p_item_id: string; p_price_list_id: string; p_days?: number; p_limit?: number }; Returns: Json };
      list_item_purchase_lot_sources: { Args: { p_company_id: string; p_item_id: string }; Returns: Json };
      get_stock_purchase_valuation: { Args: { p_company_id: string }; Returns: Json };
      stock_entry_capabilities: { Args: { p_company_id: string }; Returns: Json };
      get_document_material_cost_coverage: { Args: { p_company_id: string; p_document_ids: string[]; p_include_returns?: boolean }; Returns: Json };
      ux_analytics_can_manage: { Args: { p_company_id: string }; Returns: boolean };
      ux_analytics_state: { Args: { p_company_id: string }; Returns: Json };
      ux_analytics_set_enabled: { Args: { p_company_id: string; p_enabled: boolean }; Returns: Json };
      ux_analytics_record: { Args: { p_company_id: string; p_generation: number; p_events: Json }; Returns: boolean };
      ux_analytics_summary: { Args: { p_company_id: string; p_route: string; p_viewport: string; p_days: number }; Returns: Json };
      recalculate_price_list: { Args: { p_price_list_id: string; p_actor?: string | null }; Returns: number }

      register_customer_account_credit_manual: {
        Args: { p_company_id: string; p_customer_id: string; p_amount: number; p_description?: string; p_business_date?: string; p_notes?: string | null; p_metadata?: Json };
        Returns: Database["public"]["Tables"]["customer_account_entries"]["Row"];
      }
      list_customer_account_entries: {
        Args: { p_company_id: string; p_customer_id: string; p_limit?: number };
        Returns: Database["public"]["Tables"]["customer_account_entries"]["Row"][];
      }
      list_document_salespeople: { Args: { p_company_id: string }; Returns: { id: string; name: string }[] };
      set_document_external_invoice: {
        Args: { p_document_id: string; p_external_invoice_number: string; p_external_invoice_date?: string | null };
        Returns: Database["public"]["Tables"]["documents"]["Row"];
      }
      clear_document_external_invoice: { Args: { p_document_id: string }; Returns: Database["public"]["Tables"]["documents"]["Row"] };
      get_public_document_payload: { Args: { p_token: string }; Returns: Json };
      create_document_share_link: {
        Args: { p_document_id: string; p_expires_at?: string | null };
        Returns: Database["public"]["Tables"]["document_share_links"]["Row"];
      }
      revoke_document_share_link: { Args: { p_token: string }; Returns: undefined };
      list_users_with_access: { Args: Record<PropertyKey, never>; Returns: { user_id: string; email: string | null; full_name: string | null; global_roles: string[]; companies: Json }[] };
      upsert_product_combo_with_lines: { Args: { p_company_id: string; p_combo_id?: string | null; p_name?: string | null; p_description?: string | null; p_is_active?: boolean; p_lines?: Json }; Returns: string };
      upsert_product_combo_with_lines_v2: { Args: { p_company_id: string; p_combo_id: string | null; p_name: string; p_description: string | null; p_is_active: boolean; p_lines: Json; p_expected_updated_at: string | null; p_expected_line_ids: string[] }; Returns: string };
      set_product_combo_active_v2: { Args: { p_company_id: string; p_combo_id: string; p_is_active: boolean; p_expected_updated_at: string }; Returns: string };
      get_product_combo_catalog_v2: { Args: { p_company_id: string; p_include_inactive: boolean }; Returns: Json };
      create_product_combo_atomic_v3: { Args: { p_company_id: string; p_request_id: string; p_name: string; p_description: string | null; p_is_active: boolean; p_lines: Json; p_cancel_if_missing: boolean }; Returns: Json };

      get_stock_overview: { Args: { p_company_id: string }; Returns: Json }
      list_stock_cost_lots: { Args: { p_company_id: string; p_item_id: string }; Returns: Json }
      list_physical_inventory_counts: { Args: { p_company_id: string; p_page: number; p_page_size: number }; Returns: Json }
      get_physical_inventory_count: { Args: { p_company_id: string; p_count_id: string }; Returns: Json }
      create_physical_inventory_count: { Args: { p_company_id: string; p_count_id: string; p_title: string; p_blind: boolean; p_item_ids: string[] }; Returns: string }
      save_physical_inventory_count: { Args: { p_company_id: string; p_count_id: string; p_revision: number; p_quantities: Json }; Returns: number }
      refresh_physical_inventory_baselines: { Args: { p_company_id: string; p_count_id: string; p_revision: number }; Returns: number }
      apply_physical_inventory_count: { Args: { p_company_id: string; p_count_id: string; p_revision: number; p_reason: string }; Returns: Json }
      cancel_physical_inventory_count: { Args: { p_company_id: string; p_count_id: string; p_revision: number; p_reason: string }; Returns: undefined }
      list_stock_movements_page: {
        Args: { p_company_id: string; p_search?: string; p_page?: number; p_page_size?: number }
        Returns: Json
      }
      list_pricing_items_page: {
        Args: { p_company_id: string; p_list_id?: string | null; p_search?: string; p_page?: number; p_page_size?: number; p_stock_filter?: string };
        Returns: Json;
      };
      get_price_list_metrics: {
        Args: { p_company_id: string; p_list_id?: string | null; p_round_enabled?: boolean; p_round_increment?: number };
        Returns: Json;
      };
      search_quick_prices: {
        Args: { p_company_id: string; p_price_list_id: string; p_search: string; p_page?: number }
        Returns: Json
      }
      list_items_page: {
        Args: {
          p_company_id: string
          p_search?: string
          p_status?: string
          p_category?: string
          p_supplier?: string
          p_stock?: string
          p_sort?: string
          p_direction?: string
          p_page?: number
          p_page_size?: number
        }
        Returns: Json
      }
      list_documents_page: {
        Args: {
          p_company_id: string
          p_search?: string
          p_type?: string
          p_status?: string
          p_customer_id?: string | null
          p_technician_id?: string | null
          p_date_from?: string | null
          p_date_to?: string | null
          p_page?: number
          p_page_size?: number
        }
        Returns: Json
      }
      documents_page_cash_usage: {
        Args: { p_company_id: string; p_document_ids: string[] }
        Returns: { document_id: string }[]
      }
      normalize_document_search: {
        Args: { p_value: string }
        Returns: string
      }
      create_company: {
        Args: { p_name: string; p_slug: string }
        Returns: Database["public"]["Tables"]["companies"]["Row"]
      }
      get_dashboard_operational_overview: {
        Args: { p_company_id: string }
        Returns: Json
      }
      get_dashboard_business_insights: {
        Args: { p_company_id: string }
        Returns: Json
      }
      search_items: {
        Args: {
          p_company_id: string
          p_limit?: number
          p_query: string
        }
        Returns: {
          attributes: string | null
          brand: string | null
          id: string
          model: string | null
          name: string
          sku: string
          supplier: string | null
          category: string | null
          unit: string
        }[]
      }
      search_items_v2: {
        Args: { p_company_id: string; p_limit?: number; p_query: string }
        Returns: { attributes: string | null; brand: string | null; id: string; model: string | null; name: string; sku: string; supplier: string | null; category: string | null; unit: string; characteristics_v2: Json | null }[]
      }
      list_item_normalization_candidates: { Args: { p_company_id: string; p_search?: string; p_page?: number; p_page_size?: number }; Returns: Json }
      apply_reviewed_item_normalization: { Args: { p_company_id: string; p_operation_id: string; p_rows: Json }; Returns: Json }
      list_item_normalization_events: { Args: { p_company_id: string; p_page?: number; p_page_size?: number }; Returns: Json }
      revert_item_normalization: { Args: { p_company_id: string; p_event_id: string; p_expected_updated_at: string }; Returns: Json }
      register_cash_expense_atomic: {
        Args: { p_company_id: string; p_operation_id: string; p_business_date: string; p_expense_kind: Database["public"]["Enums"]["cash_expense_kind"]; p_category: string; p_amount: number; p_description: string; p_has_receipt: boolean; p_receipt_reference: string | null; p_notes: string | null }
        Returns: Json
      }
      verify_cash_expense_attempt: {
        Args: { p_company_id: string; p_operation_id: string }
        Returns: Json
      }
      register_manual_stock_movement_atomic: {
        Args: { p_company_id: string; p_item_id: string; p_operation_id: string; p_type: Database["public"]["Enums"]["movement_type"]; p_quantity: number; p_reference: string | null; p_unit_cost_ars: number | null; p_purchase_supplier: string | null }
        Returns: Database["public"]["Tables"]["stock_movements"]["Row"]
      }
      register_item_stock_entry_atomic: {
        Args: { p_company_id: string; p_item_id: string; p_operation_id: string; p_quantity: number }
        Returns: Database["public"]["Tables"]["stock_movements"]["Row"]
      }
      create_item_complete: {
        Args: {
          p_company_id: string
          p_operation_id: string
          p_item: Json
          p_cost?: number | null
          p_initial_stock?: number
          p_aliases?: Json
          p_prices?: Json
        }
        Returns: Database["public"]["Tables"]["items"]["Row"]
      }
      update_item_base_cost: {
        Args: {
          p_base_cost: number
          p_company_id: string
          p_item_id: string
        }
        Returns: Database["public"]["Tables"]["item_pricing_base"]["Row"]
      }
      attach_cash_sale_receipt: {
        Args: {
          p_document_id?: string
          p_receipt_kind: Database["public"]["Enums"]["cash_receipt_kind"]
          p_receipt_reference?: string
          p_sale_id: string
        }
        Returns: {
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string | null
          id: string
          notes: string | null
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          receipt_kind: Database["public"]["Enums"]["cash_receipt_kind"]
          receipt_reference: string | null
          sold_at: string
          status: Database["public"]["Enums"]["cash_sale_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_sales"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cancel_cash_expense: {
        Args: { p_expense_id: string; p_reason?: string }
        Returns: {
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          category: string
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          description: string
          expense_kind: Database["public"]["Enums"]["cash_expense_kind"]
          has_receipt: boolean
          id: string
          notes: string | null
          receipt_reference: string | null
          spent_at: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_expenses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cancel_cash_adjustment: {
        Args: { p_adjustment_id: string; p_reason?: string }
        Returns: {
          adjustment_kind: string
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string
          id: string
          notes: string | null
          occurred_at: string
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          signed_amount: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_adjustments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cancel_cash_sale: {
        Args: { p_reason?: string; p_sale_id: string }
        Returns: {
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string | null
          id: string
          notes: string | null
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          receipt_kind: Database["public"]["Enums"]["cash_receipt_kind"]
          receipt_reference: string | null
          sold_at: string
          status: Database["public"]["Enums"]["cash_sale_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_sales"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_cash_closure: {
        Args: {
          p_closure_id: string
          p_counted_cash_total: number
          p_counted_point_total?: number
          p_counted_transfer_total?: number
          p_notes?: string
        }
        Returns: {
          business_date: string
          cash_difference: number | null
          closed_at: string | null
          company_id: string
          counted_cash_total: number | null
          counted_point_total: number | null
          counted_transfer_total: number | null
          created_at: string
          created_by: string
          expected_account_expenses_total: number
          expected_account_sales_total: number
          expected_cash_expenses_total: number
          expected_cash_sales_total: number
          expected_cash_to_render: number
          expected_non_cash_total: number
          expected_point_sales_total: number
          expected_sales_total: number
          expected_transfer_sales_total: number
          id: string
          notes: string | null
          point_difference: number | null
          responsible_id: string
          status: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_closures"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_supplier_catalog_import: {
        Args: {
          p_catalog_id?: string
          p_catalog_notes?: string
          p_catalog_title?: string
          p_lines?: Json
          p_supplier_document_id: string
          p_supplier_id: string
          p_version_title?: string
        }
        Returns: Json
      }
      create_supplier_catalog_import_atomic: {
        Args: {
          p_catalog_id?: string
          p_catalog_notes?: string
          p_catalog_title?: string
          p_document_notes?: string
          p_document_title: string
          p_file_name: string
          p_file_type: string
          p_lines?: Json
          p_supplier_id: string
          p_version_title?: string
        }
        Returns: Json
      }
      get_or_create_cash_closure: {
        Args: { p_business_date: string; p_company_id: string }
        Returns: {
          business_date: string
          cash_difference: number | null
          closed_at: string | null
          company_id: string
          counted_cash_total: number | null
          counted_point_total: number | null
          counted_transfer_total: number | null
          created_at: string
          created_by: string
          expected_account_expenses_total: number
          expected_account_sales_total: number
          expected_cash_expenses_total: number
          expected_cash_sales_total: number
          expected_cash_to_render: number
          expected_non_cash_total: number
          expected_point_sales_total: number
          expected_sales_total: number
          expected_transfer_sales_total: number
          id: string
          notes: string | null
          point_difference: number | null
          responsible_id: string
          status: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_closures"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      open_cash_closure: {
        Args: { p_business_date: string; p_company_id: string }
        Returns: {
          business_date: string
          cash_difference: number | null
          closed_at: string | null
          company_id: string
          counted_cash_total: number | null
          counted_point_total: number | null
          counted_transfer_total: number | null
          created_at: string
          created_by: string
          expected_account_expenses_total: number
          expected_account_sales_total: number
          expected_cash_expenses_total: number
          expected_cash_sales_total: number
          expected_cash_to_render: number
          expected_non_cash_total: number
          expected_point_sales_total: number
          expected_sales_total: number
          expected_transfer_sales_total: number
          id: string
          notes: string | null
          point_difference: number | null
          responsible_id: string
          status: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_closures"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_user_company_ids: { Args: { _user_id: string }; Returns: string[] }
      has_company_permission: {
        Args: {
          _company_id: string
          _permission_code: string
          _user_id: string
        }
        Returns: boolean
      }
      has_company_role: {
        Args: { _company_id: string; _role_code: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_company_member: {
        Args: { _company_id: string; _user_id: string }
        Returns: boolean
      }
      is_superadmin: { Args: { _user_id: string }; Returns: boolean }
      save_user_company_access: {
        Args: {
          p_company_id: string
          p_permission_overrides?: Json
          p_role_id: string
          p_status: Database["public"]["Enums"]["company_user_status"]
          p_user_id: string
        }
        Returns: string
      }
      approve_budget_create_remito: { Args: { p_document_id: string }; Returns: string }
      duplicate_document: {
        Args: { p_document_id: string }
        Returns: {
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_kind: Database["public"]["Enums"]["document_customer_kind"]
          customer_name: string | null
          customer_tax_condition: string | null
          customer_tax_id: string | null
          delivery_address: string | null
          discount_total: number
          doc_type: Database["public"]["Enums"]["document_type"]
          document_number: number | null
          id: string
          internal_remito_type:
            | Database["public"]["Enums"]["internal_remito_type"]
            | null
          issue_date: string
          notes: string | null
          payment_terms: string | null
          point_of_sale: number
          price_list_id: string | null
          salesperson: string | null
          source_document_id: string | null
          source_document_number_snapshot: string | null
          source_document_type:
            | Database["public"]["Enums"]["document_type"]
            | null
          status: Database["public"]["Enums"]["document_status"]
          subtotal: number
          tax_total: number
          total: number
          updated_at: string
          valid_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "documents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      issue_document: {
        Args: { p_document_id: string }
        Returns: {
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_kind: Database["public"]["Enums"]["document_customer_kind"]
          customer_name: string | null
          customer_tax_condition: string | null
          customer_tax_id: string | null
          delivery_address: string | null
          discount_total: number
          doc_type: Database["public"]["Enums"]["document_type"]
          document_number: number | null
          id: string
          internal_remito_type:
            | Database["public"]["Enums"]["internal_remito_type"]
            | null
          issue_date: string
          notes: string | null
          payment_terms: string | null
          point_of_sale: number
          price_list_id: string | null
          salesperson: string | null
          source_document_id: string | null
          source_document_number_snapshot: string | null
          source_document_type:
            | Database["public"]["Enums"]["document_type"]
            | null
          status: Database["public"]["Enums"]["document_status"]
          subtotal: number
          tax_total: number
          total: number
          updated_at: string
          valid_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "documents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      recalculate_cash_closure_totals: {
        Args: { p_closure_id: string }
        Returns: {
          business_date: string
          cash_difference: number | null
          closed_at: string | null
          company_id: string
          counted_cash_total: number | null
          counted_point_total: number | null
          counted_transfer_total: number | null
          created_at: string
          created_by: string
          expected_account_expenses_total: number
          expected_account_sales_total: number
          expected_cash_expenses_total: number
          expected_cash_sales_total: number
          expected_cash_to_render: number
          expected_non_cash_total: number
          expected_point_sales_total: number
          expected_sales_total: number
          expected_transfer_sales_total: number
          id: string
          notes: string | null
          point_difference: number | null
          responsible_id: string
          status: Database["public"]["Enums"]["cash_closure_status"]
          transfer_difference: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_closures"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      register_cash_sale_from_remito_with_invoice: {
        Args: {
          p_company_id: string
          p_document_id: string
          p_payment_method: Database["public"]["Enums"]["cash_payment_method"]
          p_external_invoice_number: string | null
        }
        Returns: Database["public"]["Tables"]["cash_sales"]["Row"]
      }
      register_cash_sale_from_remito: {
        Args: {
          p_company_id: string
          p_document_id: string
          p_payment_method: Database["public"]["Enums"]["cash_payment_method"]
        }
        Returns: {
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string | null
          id: string
          notes: string | null
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          receipt_kind: Database["public"]["Enums"]["cash_receipt_kind"]
          receipt_reference: string | null
          sold_at: string
          status: Database["public"]["Enums"]["cash_sale_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_sales"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      register_cash_adjustment_from_return: {
        Args: {
          p_business_date?: string
          p_document_id: string
          p_notes?: string
        }
        Returns: {
          adjustment_kind: string
          amount_total: number
          business_date: string
          cancelled_at: string | null
          cancelled_by: string | null
          closure_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_name_snapshot: string | null
          document_id: string
          id: string
          notes: string | null
          occurred_at: string
          payment_method: Database["public"]["Enums"]["cash_payment_method"]
          signed_amount: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_adjustments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      register_customer_account_credit_from_document: {
        Args: { p_document_id: string }
        Returns: {
          amount: number
          business_date: string
          cash_sale_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string
          description: string
          document_id: string | null
          entry_type: Database["public"]["Enums"]["customer_account_entry_type"]
          id: string
          metadata: Json
          notes: string | null
          origin_id: string
          origin_type: Database["public"]["Enums"]["customer_account_origin_type"]
        }
      }
      register_customer_account_debit_reversal_from_return_cancel: {
        Args: { p_document_id: string }
        Returns: {
          amount: number
          business_date: string
          cash_sale_id: string | null
          company_id: string
          created_at: string
          created_by: string
          customer_id: string
          description: string
          document_id: string | null
          entry_type: Database["public"]["Enums"]["customer_account_entry_type"]
          id: string
          metadata: Json
          notes: string | null
          origin_id: string
          origin_type: Database["public"]["Enums"]["customer_account_origin_type"]
        }
      }
      transition_document_status: {
        Args: {
          p_document_id: string
          p_target_status: Database["public"]["Enums"]["document_status"]
        }
        Returns: {
          company_id: string
          created_at: string
          created_by: string
          customer_id: string | null
          customer_kind: Database["public"]["Enums"]["document_customer_kind"]
          customer_name: string | null
          customer_tax_condition: string | null
          customer_tax_id: string | null
          delivery_address: string | null
          discount_total: number
          doc_type: Database["public"]["Enums"]["document_type"]
          document_number: number | null
          id: string
          internal_remito_type:
            | Database["public"]["Enums"]["internal_remito_type"]
            | null
          issue_date: string
          notes: string | null
          payment_terms: string | null
          point_of_sale: number
          price_list_id: string | null
          salesperson: string | null
          source_document_id: string | null
          source_document_number_snapshot: string | null
          source_document_type:
            | Database["public"]["Enums"]["document_type"]
            | null
          status: Database["public"]["Enums"]["document_status"]
          subtotal: number
          tax_total: number
          total: number
          updated_at: string
          valid_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "documents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      app_role: "admin" | "user" | "superadmin"
      customer_account_entry_type: "DEBIT" | "CREDIT"
      customer_account_origin_type: "DOCUMENT" | "CASH_SALE" | "MANUAL"
      cash_closure_status: "ABIERTO" | "CERRADO"
      cash_event_entity_type: "VENTA" | "GASTO" | "CIERRE"
      cash_expense_kind: "CAJA" | "CUENTA_CORRIENTE"
      cash_payment_method:
        | "EFECTIVO"
        | "EFECTIVO_REMITO"
        | "EFECTIVO_FACTURABLE"
        | "SERVICIOS_REMITO"
        | "POINT"
        | "TRANSFERENCIA"
        | "CUENTA_CORRIENTE"
      cash_receipt_kind: "PENDIENTE" | "REMITO" | "FACTURA"
      cash_sale_status:
        | "REGISTRADA"
        | "PENDIENTE_COMPROBANTE"
        | "COMPROBANTADA"
        | "ANULADA"
      company_status: "ACTIVE" | "INACTIVE"
      company_user_status: "ACTIVE" | "INACTIVE"
      document_customer_kind: "GENERAL" | "INTERNO" | "EMPRESA"
      document_status:
        | "BORRADOR"
        | "ENVIADO"
        | "APROBADO"
        | "RECHAZADO"
        | "EMITIDO"
        | "ANULADO"
      document_type: "PRESUPUESTO" | "REMITO" | "REMITO_DEVOLUCION"
      internal_remito_type: "CUENTA_CORRIENTE" | "DESCUENTO_SUELDO" | "MATERIALES_TRABAJO"
      item_demand_profile: "LOW" | "MEDIUM" | "HIGH"
      match_status: "MATCHED" | "PENDING" | "NEW"
      movement_type: "IN" | "OUT" | "ADJUSTMENT"
      permission_effect: "ALLOW" | "DENY"
      quote_status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED"
      role_scope: "GLOBAL" | "COMPANY"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["admin", "user", "superadmin"],
      customer_account_entry_type: ["DEBIT", "CREDIT"],
      customer_account_origin_type: ["DOCUMENT", "CASH_SALE", "MANUAL"],
      cash_closure_status: ["ABIERTO", "CERRADO"],
      cash_event_entity_type: ["VENTA", "GASTO", "CIERRE"],
      cash_expense_kind: ["CAJA", "CUENTA_CORRIENTE"],
      cash_payment_method: [
        "EFECTIVO",
        "EFECTIVO_REMITO",
        "EFECTIVO_FACTURABLE",
        "SERVICIOS_REMITO",
        "POINT",
        "TRANSFERENCIA",
        "CUENTA_CORRIENTE",
      ],
      cash_receipt_kind: ["PENDIENTE", "REMITO", "FACTURA"],
      cash_sale_status: [
        "REGISTRADA",
        "PENDIENTE_COMPROBANTE",
        "COMPROBANTADA",
        "ANULADA",
      ],
      company_status: ["ACTIVE", "INACTIVE"],
      company_user_status: ["ACTIVE", "INACTIVE"],
      document_customer_kind: ["GENERAL", "INTERNO", "EMPRESA"],
      document_status: [
        "BORRADOR",
        "ENVIADO",
        "APROBADO",
        "RECHAZADO",
        "EMITIDO",
        "ANULADO",
      ],
      document_type: ["PRESUPUESTO", "REMITO", "REMITO_DEVOLUCION"],
      internal_remito_type: ["CUENTA_CORRIENTE", "DESCUENTO_SUELDO", "MATERIALES_TRABAJO"],
      item_demand_profile: ["LOW", "MEDIUM", "HIGH"],
      match_status: ["MATCHED", "PENDING", "NEW"],
      movement_type: ["IN", "OUT", "ADJUSTMENT"],
      permission_effect: ["ALLOW", "DENY"],
      quote_status: ["DRAFT", "SENT", "ACCEPTED", "REJECTED"],
      role_scope: ["GLOBAL", "COMPANY"],
    },
  },
} as const
