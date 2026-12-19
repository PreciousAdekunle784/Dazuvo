
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "ai_files": {
                  Row: {
                    "api_key_id": string | null,"bucket": string,"created_at": string,"height": number | null,"id": string,"kind": string,"mime_type": string,"model_id": string | null,"model_slug": string | null,"purpose": string,"request_id": string,"size_bytes": number,"status": string,"storage_path": string,"user_id": string | null,"width": number | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "api_key_id"?: string | null,"bucket"?: string,"created_at"?: string,"height"?: number | null,"id"?: string,"kind"?: string,"mime_type": string,"model_id"?: string | null,"model_slug"?: string | null,"purpose": string,"request_id": string,"size_bytes": number,"status"?: string,"storage_path": string,"user_id"?: string | null,"width"?: number | null,"workspace_id": string
                  }
                  Update: {
                    "api_key_id"?: string | null,"bucket"?: string,"created_at"?: string,"height"?: number | null,"id"?: string,"kind"?: string,"mime_type"?: string,"model_id"?: string | null,"model_slug"?: string | null,"purpose"?: string,"request_id"?: string,"size_bytes"?: number,"status"?: string,"storage_path"?: string,"user_id"?: string | null,"width"?: number | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_files_api_key_id_fkey"
      columns: ["api_key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_files_model_id_fkey"
      columns: ["model_id"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_files_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_files_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_jobs": {
                  Row: {
                    "api_key_id": string | null,"attempts": number,"created_at": string,"deployment_fallback": boolean,"error": string | null,"error_code": string | null,"finished_at": string | null,"id": string,"input": NonNullable<Json>,"kind": string,"locked_until": string | null,"max_attempts": number,"model_id": string | null,"model_slug": string,"progress": number | null,"provider": string | null,"provider_job_id": string | null,"provider_kind": string | null,"provider_model": string | null,"request_id": string,"requested_model": string,"reservation_id": string | null,"result": Json | null,"route_id": string | null,"run_after": string,"started_at": string | null,"status": string,"updated_at": string,"user_id": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "api_key_id"?: string | null,"attempts"?: number,"created_at"?: string,"deployment_fallback"?: boolean,"error"?: string | null,"error_code"?: string | null,"finished_at"?: string | null,"id"?: string,"input": NonNullable<Json>,"kind": string,"locked_until"?: string | null,"max_attempts"?: number,"model_id"?: string | null,"model_slug": string,"progress"?: number | null,"provider"?: string | null,"provider_job_id"?: string | null,"provider_kind"?: string | null,"provider_model"?: string | null,"request_id": string,"requested_model": string,"reservation_id"?: string | null,"result"?: Json | null,"route_id"?: string | null,"run_after"?: string,"started_at"?: string | null,"status"?: string,"updated_at"?: string,"user_id"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "api_key_id"?: string | null,"attempts"?: number,"created_at"?: string,"deployment_fallback"?: boolean,"error"?: string | null,"error_code"?: string | null,"finished_at"?: string | null,"id"?: string,"input"?: NonNullable<Json>,"kind"?: string,"locked_until"?: string | null,"max_attempts"?: number,"model_id"?: string | null,"model_slug"?: string,"progress"?: number | null,"provider"?: string | null,"provider_job_id"?: string | null,"provider_kind"?: string | null,"provider_model"?: string | null,"request_id"?: string,"requested_model"?: string,"reservation_id"?: string | null,"result"?: Json | null,"route_id"?: string | null,"run_after"?: string,"started_at"?: string | null,"status"?: string,"updated_at"?: string,"user_id"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_jobs_api_key_id_fkey"
      columns: ["api_key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_jobs_model_id_fkey"
      columns: ["model_id"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_jobs_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "model_routes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_jobs_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_jobs_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_models": {
                  Row: {
                    "capabilities": NonNullable<Json>,"category": string,"commercial_use": string,"context_window": number | null,"created_at": string,"description": string,"display_name": string,"enabled": boolean,"id": string,"intended_use": string,"licence_name": string,"licence_url": string | null,"modality": string,"model_id": string,"provider": string,"routing_strategy": string | null,"slug": string,"sort": number,"updated_at": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capabilities"?: NonNullable<Json>,"category": string,"commercial_use"?: string,"context_window"?: number | null,"created_at"?: string,"description"?: string,"display_name": string,"enabled"?: boolean,"id"?: string,"intended_use"?: string,"licence_name"?: string,"licence_url"?: string | null,"modality"?: string,"model_id": string,"provider": string,"routing_strategy"?: string | null,"slug": string,"sort"?: number,"updated_at"?: string,"version"?: string
                  }
                  Update: {
                    "capabilities"?: NonNullable<Json>,"category"?: string,"commercial_use"?: string,"context_window"?: number | null,"created_at"?: string,"description"?: string,"display_name"?: string,"enabled"?: boolean,"id"?: string,"intended_use"?: string,"licence_name"?: string,"licence_url"?: string | null,"modality"?: string,"model_id"?: string,"provider"?: string,"routing_strategy"?: string | null,"slug"?: string,"sort"?: number,"updated_at"?: string,"version"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ai_prices": {
                  Row: {
                    "created_at": string,"id": string,"input_per_mtok": number | null,"notes": string,"output_per_mtok": number | null,"per_audio_minute": number | null,"per_image": number | null,"per_mchars": number | null,"per_video_second": number | null,"provider_id": string,"provider_model_id": string,"source_url": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"input_per_mtok"?: number | null,"notes"?: string,"output_per_mtok"?: number | null,"per_audio_minute"?: number | null,"per_image"?: number | null,"per_mchars"?: number | null,"per_video_second"?: number | null,"provider_id": string,"provider_model_id": string,"source_url"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"input_per_mtok"?: number | null,"notes"?: string,"output_per_mtok"?: number | null,"per_audio_minute"?: number | null,"per_image"?: number | null,"per_mchars"?: number | null,"per_video_second"?: number | null,"provider_id"?: string,"provider_model_id"?: string,"source_url"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_prices_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "ai_providers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_prices_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_providers": {
                  Row: {
                    "adapter": string,"authorised": boolean,"base_url": string | null,"builtin": boolean,"created_at": string,"data_handling": string,"enabled": boolean,"id": string,"kind": string,"label": string,"secret_env": string | null,"start_timeout_ms": number,"timeout_ms": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "adapter"?: string,"authorised"?: boolean,"base_url"?: string | null,"builtin"?: boolean,"created_at"?: string,"data_handling"?: string,"enabled"?: boolean,"id": string,"kind": string,"label": string,"secret_env"?: string | null,"start_timeout_ms"?: number,"timeout_ms"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "adapter"?: string,"authorised"?: boolean,"base_url"?: string | null,"builtin"?: boolean,"created_at"?: string,"data_handling"?: string,"enabled"?: boolean,"id"?: string,"kind"?: string,"label"?: string,"secret_env"?: string | null,"start_timeout_ms"?: number,"timeout_ms"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_providers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_requests": {
                  Row: {
                    "api_key_id": string | null,"attempts": number,"audio_ms": number | null,"business_context": boolean,"characters": number | null,"conversation_id": string | null,"cost_estimate": number | null,"created_at": string,"deployment_fallback": boolean,"endpoint": string | null,"error": string | null,"error_code": string | null,"http_status": number | null,"id": number,"image_count": number | null,"input_tokens": number | null,"kind": string,"latency_ms": number | null,"model": string,"model_ref": string | null,"output_tokens": number | null,"provider": string,"provider_kind": string | null,"request_id": string,"requested_model": string | null,"route_id": string | null,"selection": string | null,"source": string,"status": string,"user_id": string | null,"video_ms": number | null,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "api_key_id"?: string | null,"attempts"?: number,"audio_ms"?: number | null,"business_context"?: boolean,"characters"?: number | null,"conversation_id"?: string | null,"cost_estimate"?: number | null,"created_at"?: string,"deployment_fallback"?: boolean,"endpoint"?: string | null,"error"?: string | null,"error_code"?: string | null,"http_status"?: number | null,"id"?: never,"image_count"?: number | null,"input_tokens"?: number | null,"kind": string,"latency_ms"?: number | null,"model": string,"model_ref"?: string | null,"output_tokens"?: number | null,"provider": string,"provider_kind"?: string | null,"request_id"?: string,"requested_model"?: string | null,"route_id"?: string | null,"selection"?: string | null,"source"?: string,"status": string,"user_id"?: string | null,"video_ms"?: number | null,"workspace_id"?: string | null
                  }
                  Update: {
                    "api_key_id"?: string | null,"attempts"?: number,"audio_ms"?: number | null,"business_context"?: boolean,"characters"?: number | null,"conversation_id"?: string | null,"cost_estimate"?: number | null,"created_at"?: string,"deployment_fallback"?: boolean,"endpoint"?: string | null,"error"?: string | null,"error_code"?: string | null,"http_status"?: number | null,"id"?: never,"image_count"?: number | null,"input_tokens"?: number | null,"kind"?: string,"latency_ms"?: number | null,"model"?: string,"model_ref"?: string | null,"output_tokens"?: number | null,"provider"?: string,"provider_kind"?: string | null,"request_id"?: string,"requested_model"?: string | null,"route_id"?: string | null,"selection"?: string | null,"source"?: string,"status"?: string,"user_id"?: string | null,"video_ms"?: number | null,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_requests_api_key_id_fkey"
      columns: ["api_key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_requests_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "model_routes"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_settings": {
                  Row: {
                    "auto_enabled": boolean,"creative_keywords": (string)[],"default_model": string | null,"deployment_failover": boolean,"dictation_enabled": boolean,"id": boolean,"long_prompt_chars": number,"reasoning_keywords": (string)[],"route_creative": string | null,"route_fast": string | null,"route_reasoning": string | null,"routing_strategy": string,"stt_model": string,"stt_provider": string,"tts_model": string,"tts_provider": string,"tts_voices": (string)[],"updated_at": string,"updated_by": string | null,"voice_mode_enabled": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_enabled"?: boolean,"creative_keywords"?: (string)[],"default_model"?: string | null,"deployment_failover"?: boolean,"dictation_enabled"?: boolean,"id"?: boolean,"long_prompt_chars"?: number,"reasoning_keywords"?: (string)[],"route_creative"?: string | null,"route_fast"?: string | null,"route_reasoning"?: string | null,"routing_strategy"?: string,"stt_model"?: string,"stt_provider"?: string,"tts_model"?: string,"tts_provider"?: string,"tts_voices"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"voice_mode_enabled"?: boolean
                  }
                  Update: {
                    "auto_enabled"?: boolean,"creative_keywords"?: (string)[],"default_model"?: string | null,"deployment_failover"?: boolean,"dictation_enabled"?: boolean,"id"?: boolean,"long_prompt_chars"?: number,"reasoning_keywords"?: (string)[],"route_creative"?: string | null,"route_fast"?: string | null,"route_reasoning"?: string | null,"routing_strategy"?: string,"stt_model"?: string,"stt_provider"?: string,"tts_model"?: string,"tts_provider"?: string,"tts_voices"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"voice_mode_enabled"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_settings_default_model_fkey"
      columns: ["default_model"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_settings_route_creative_fkey"
      columns: ["route_creative"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_settings_route_fast_fkey"
      columns: ["route_fast"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_settings_route_reasoning_fkey"
      columns: ["route_reasoning"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_usage": {
                  Row: {
                    "api_key_id": string | null,"attempts": number,"audio_ms": number | null,"characters": number | null,"cost_basis": string,"created_at": string,"deployment_fallback": boolean,"id": number,"images": number | null,"input_tokens": number | null,"kind": string,"modality": string,"model": string,"model_ref": string | null,"output_tokens": number | null,"price": NonNullable<Json>,"processing_ms": number | null,"provider": string,"provider_cost_usd": number | null,"provider_kind": string | null,"request_id": string | null,"requested_model": string | null,"self_hosted_cost_usd": number | null,"source": string,"status": string,"user_id": string | null,"video_ms": number | null,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "api_key_id"?: string | null,"attempts"?: number,"audio_ms"?: number | null,"characters"?: number | null,"cost_basis": string,"created_at"?: string,"deployment_fallback"?: boolean,"id"?: never,"images"?: number | null,"input_tokens"?: number | null,"kind": string,"modality": string,"model": string,"model_ref"?: string | null,"output_tokens"?: number | null,"price"?: NonNullable<Json>,"processing_ms"?: number | null,"provider": string,"provider_cost_usd"?: number | null,"provider_kind"?: string | null,"request_id"?: string | null,"requested_model"?: string | null,"self_hosted_cost_usd"?: number | null,"source": string,"status": string,"user_id"?: string | null,"video_ms"?: number | null,"workspace_id"?: string | null
                  }
                  Update: {
                    "api_key_id"?: string | null,"attempts"?: number,"audio_ms"?: number | null,"characters"?: number | null,"cost_basis"?: string,"created_at"?: string,"deployment_fallback"?: boolean,"id"?: never,"images"?: number | null,"input_tokens"?: number | null,"kind"?: string,"modality"?: string,"model"?: string,"model_ref"?: string | null,"output_tokens"?: number | null,"price"?: NonNullable<Json>,"processing_ms"?: number | null,"provider"?: string,"provider_cost_usd"?: number | null,"provider_kind"?: string | null,"request_id"?: string | null,"requested_model"?: string | null,"self_hosted_cost_usd"?: number | null,"source"?: string,"status"?: string,"user_id"?: string | null,"video_ms"?: number | null,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_api_key_id_fkey"
      columns: ["api_key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_request_id_fkey"
      columns: ["request_id"]
isOneToOne: true
      referencedRelation: "ai_requests"
      referencedColumns: ["request_id"]
    },{
      foreignKeyName: "ai_usage_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"api_key_models": {
                  Row: {
                    "key_id": string,"model_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key_id": string,"model_id": string
                  }
                  Update: {
                    "key_id"?: string,"model_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "api_key_models_key_id_fkey"
      columns: ["key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "api_key_models_model_id_fkey"
      columns: ["model_id"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    }
                  ]
                },"api_key_permissions": {
                  Row: {
                    "id": number,"key_id": string,"scope": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"key_id": string,"scope": string
                  }
                  Update: {
                    "id"?: never,"key_id"?: string,"scope"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "api_key_permissions_key_id_fkey"
      columns: ["key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    }
                  ]
                },"api_keys": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"key_hash": string,"last_used_at": string | null,"lookup": string,"monthly_request_quota": number | null,"name": string,"rate_limit_per_minute": number,"revoked_at": string | null,"revoked_by": string | null,"rotated_from": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"key_hash": string,"last_used_at"?: string | null,"lookup": string,"monthly_request_quota"?: number | null,"name": string,"rate_limit_per_minute"?: number,"revoked_at"?: string | null,"revoked_by"?: string | null,"rotated_from"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"key_hash"?: string,"last_used_at"?: string | null,"lookup"?: string,"monthly_request_quota"?: number | null,"name"?: string,"rate_limit_per_minute"?: number,"revoked_at"?: string | null,"revoked_by"?: string | null,"rotated_from"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "api_keys_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "api_keys_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "api_keys_rotated_from_fkey"
      columns: ["rotated_from"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "api_keys_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"assets": {
                  Row: {
                    "bucket": string,"created_at": string,"file_name": string,"id": string,"kind": string,"mime_type": string,"project_id": string | null,"size_bytes": number,"status": string,"storage_path": string,"updated_at": string,"uploaded_by": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bucket"?: string,"created_at"?: string,"file_name": string,"id"?: string,"kind": string,"mime_type": string,"project_id"?: string | null,"size_bytes": number,"status"?: string,"storage_path": string,"updated_at"?: string,"uploaded_by"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "bucket"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"kind"?: string,"mime_type"?: string,"project_id"?: string | null,"size_bytes"?: number,"status"?: string,"storage_path"?: string,"updated_at"?: string,"uploaded_by"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "assets_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"audience_segments": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"is_primary": boolean,"motivations": string | null,"name": string,"needs": string | null,"objections": string | null,"position": number,"problems": string | null,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_primary"?: boolean,"motivations"?: string | null,"name": string,"needs"?: string | null,"objections"?: string | null,"position"?: number,"problems"?: string | null,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_primary"?: boolean,"motivations"?: string | null,"name"?: string,"needs"?: string | null,"objections"?: string | null,"position"?: number,"problems"?: string | null,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audience_segments_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"id": number,"metadata": NonNullable<Json>,"scope": string,"target_id": string | null,"target_type": string | null,"workspace_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"scope": string,"target_id"?: string | null,"target_type"?: string | null,"workspace_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"scope"?: string,"target_id"?: string | null,"target_type"?: string | null,"workspace_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_settings": {
                  Row: {
                    "id": boolean,"past_due_grace_days": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"past_due_grace_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"past_due_grace_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_colors": {
                  Row: {
                    "created_at": string,"hex": string,"id": string,"name": string | null,"position": number,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"hex": string,"id"?: string,"name"?: string | null,"position"?: number,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"hex"?: string,"id"?: string,"name"?: string | null,"position"?: number,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_colors_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_profiles": {
                  Row: {
                    "created_at": string,"messaging_guidelines": string | null,"positioning": string | null,"tagline": string | null,"updated_at": string,"voice": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"messaging_guidelines"?: string | null,"positioning"?: string | null,"tagline"?: string | null,"updated_at"?: string,"voice"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"messaging_guidelines"?: string | null,"positioning"?: string | null,"tagline"?: string | null,"updated_at"?: string,"voice"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_profiles_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: true
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"business_profiles": {
                  Row: {
                    "business_name": string | null,"business_type": string | null,"created_at": string,"description": string | null,"differentiators": string | null,"industry": string | null,"pricing_notes": string | null,"updated_at": string,"value_proposition": string | null,"website": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_name"?: string | null,"business_type"?: string | null,"created_at"?: string,"description"?: string | null,"differentiators"?: string | null,"industry"?: string | null,"pricing_notes"?: string | null,"updated_at"?: string,"value_proposition"?: string | null,"website"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "business_name"?: string | null,"business_type"?: string | null,"created_at"?: string,"description"?: string | null,"differentiators"?: string | null,"industry"?: string | null,"pricing_notes"?: string | null,"updated_at"?: string,"value_proposition"?: string | null,"website"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_profiles_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: true
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string,"id": string,"last_message_at": string,"mode": string,"model_selection": string,"project_id": string | null,"saved_at": string | null,"title": string,"updated_at": string,"use_brain": boolean,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"last_message_at"?: string,"mode"?: string,"model_selection"?: string,"project_id"?: string | null,"saved_at"?: string | null,"title"?: string,"updated_at"?: string,"use_brain"?: boolean,"workspace_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"last_message_at"?: string,"mode"?: string,"model_selection"?: string,"project_id"?: string | null,"saved_at"?: string | null,"title"?: string,"updated_at"?: string,"use_brain"?: boolean,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_lots": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string | null,"id": string,"note": string,"quantity": number,"reference": string | null,"remaining": number,"reserved": number,"source": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"note"?: string,"quantity": number,"reference"?: string | null,"remaining": number,"reserved"?: number,"source": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"id"?: string,"note"?: string,"quantity"?: number,"reference"?: string | null,"remaining"?: number,"reserved"?: number,"source"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_lots_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_lots_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_transactions": {
                  Row: {
                    "actor_id": string | null,"amount": number,"created_at": string,"id": number,"kind": string,"lot_id": string,"note": string,"reservation_id": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"amount": number,"created_at"?: string,"id"?: never,"kind": string,"lot_id": string,"note"?: string,"reservation_id"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"amount"?: number,"created_at"?: string,"id"?: never,"kind"?: string,"lot_id"?: string,"note"?: string,"reservation_id"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_transactions_lot_id_fkey"
      columns: ["lot_id"]
isOneToOne: false
      referencedRelation: "credit_lots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_transactions_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"features": {
                  Row: {
                    "description": string,"key": string,"name": string,"sort": number,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string,"key": string,"name": string,"sort"?: number,"status"?: string
                  }
                  Update: {
                    "description"?: string,"key"?: string,"name"?: string,"sort"?: number,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"idempotency_keys": {
                  Row: {
                    "api_key_id": string,"created_at": string,"expires_at": string,"fingerprint": string,"id": number,"key": string,"response_body": Json | null,"response_status": number | null,"state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "api_key_id": string,"created_at"?: string,"expires_at"?: string,"fingerprint": string,"id"?: never,"key": string,"response_body"?: Json | null,"response_status"?: number | null,"state"?: string
                  }
                  Update: {
                    "api_key_id"?: string,"created_at"?: string,"expires_at"?: string,"fingerprint"?: string,"id"?: never,"key"?: string,"response_body"?: Json | null,"response_status"?: number | null,"state"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "idempotency_keys_api_key_id_fkey"
      columns: ["api_key_id"]
isOneToOne: false
      referencedRelation: "api_keys"
      referencedColumns: ["id"]
    }
                  ]
                },"inference_servers": {
                  Row: {
                    "created_at": string,"gpu_count": number | null,"gpu_type": string,"hosting": string,"hourly_cost_usd": number | null,"max_concurrency": number | null,"notes": string,"provider_id": string,"region": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gpu_count"?: number | null,"gpu_type"?: string,"hosting"?: string,"hourly_cost_usd"?: number | null,"max_concurrency"?: number | null,"notes"?: string,"provider_id": string,"region"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"gpu_count"?: number | null,"gpu_type"?: string,"hosting"?: string,"hourly_cost_usd"?: number | null,"max_concurrency"?: number | null,"notes"?: string,"provider_id"?: string,"region"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "inference_servers_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: true
      referencedRelation: "ai_providers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inference_servers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inference_slots": {
                  Row: {
                    "acquired_at": string,"expires_at": string,"id": string,"provider_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acquired_at"?: string,"expires_at": string,"id"?: string,"provider_id": string
                  }
                  Update: {
                    "acquired_at"?: string,"expires_at"?: string,"id"?: string,"provider_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inference_slots_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "ai_providers"
      referencedColumns: ["id"]
    }
                  ]
                },"invitation_redemptions": {
                  Row: {
                    "id": string,"invitation_id": string,"redeemed_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"invitation_id": string,"redeemed_at"?: string,"user_id": string
                  }
                  Update: {
                    "id"?: string,"invitation_id"?: string,"redeemed_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitation_redemptions_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "invitations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitation_redemptions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "batch_id": string | null,"cohort": string | null,"created_at": string,"created_by": string | null,"email": string | null,"expires_at": string | null,"id": string,"label": string | null,"max_uses": number | null,"revoked_at": string | null,"revoked_by": string | null,"token_hash": string,"token_hint": string,"use_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id"?: string | null,"cohort"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"expires_at"?: string | null,"id"?: string,"label"?: string | null,"max_uses"?: number | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"token_hash": string,"token_hint": string,"use_count"?: number
                  }
                  Update: {
                    "batch_id"?: string | null,"cohort"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"expires_at"?: string | null,"id"?: string,"label"?: string | null,"max_uses"?: number | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"token_hash"?: string,"token_hint"?: string,"use_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_items": {
                  Row: {
                    "asset_id": string | null,"body": string | null,"category": string,"created_at": string,"created_by": string | null,"id": string,"kind": string,"title": string,"updated_at": string,"url": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id"?: string | null,"body"?: string | null,"category"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"title": string,"updated_at"?: string,"url"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "asset_id"?: string | null,"body"?: string | null,"category"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"title"?: string,"updated_at"?: string,"url"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_items_asset_fk"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_items_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "knowledge_items_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"marketing_objectives": {
                  Row: {
                    "created_at": string,"detail": string | null,"id": string,"position": number,"status": string,"title": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"detail"?: string | null,"id"?: string,"position"?: number,"status"?: string,"title": string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"detail"?: string | null,"id"?: string,"position"?: number,"status"?: string,"title"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "marketing_objectives_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"marketing_profiles": {
                  Row: {
                    "challenges": string | null,"channels": (string)[],"created_at": string,"current_activities": string | null,"growth_priorities": string | null,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "challenges"?: string | null,"channels"?: (string)[],"created_at"?: string,"current_activities"?: string | null,"growth_priorities"?: string | null,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "challenges"?: string | null,"channels"?: (string)[],"created_at"?: string,"current_activities"?: string | null,"growth_priorities"?: string | null,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "marketing_profiles_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: true
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"message_attachments": {
                  Row: {
                    "asset_id": string,"message_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id": string,"message_id": string
                  }
                  Update: {
                    "asset_id"?: string,"message_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_attachments_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_attachments_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "content": string,"conversation_id": string,"created_at": string,"error": string | null,"id": string,"model": string | null,"model_ref": string | null,"provider": string | null,"role": string,"routing": string | null,"sources": NonNullable<Json>,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content"?: string,"conversation_id": string,"created_at"?: string,"error"?: string | null,"id"?: string,"model"?: string | null,"model_ref"?: string | null,"provider"?: string | null,"role": string,"routing"?: string | null,"sources"?: NonNullable<Json>,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "content"?: string,"conversation_id"?: string,"created_at"?: string,"error"?: string | null,"id"?: string,"model"?: string | null,"model_ref"?: string | null,"provider"?: string | null,"role"?: string,"routing"?: string | null,"sources"?: NonNullable<Json>,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"model_routes": {
                  Row: {
                    "created_at": string,"enabled": boolean,"id": string,"model_id": string,"priority": number,"provider": string,"provider_model_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"enabled"?: boolean,"id"?: string,"model_id": string,"priority"?: number,"provider": string,"provider_model_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"enabled"?: boolean,"id"?: string,"model_id"?: string,"priority"?: number,"provider"?: string,"provider_model_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "model_routes_model_id_fkey"
      columns: ["model_id"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "model_routes_provider_fkey"
      columns: ["provider"]
isOneToOne: false
      referencedRelation: "ai_providers"
      referencedColumns: ["id"]
    }
                  ]
                },"model_usage_weights": {
                  Row: {
                    "id": string,"minimum": number,"model_id": string | null,"per_1k_characters": number,"per_1k_input": number,"per_1k_output": number,"per_audio_minute": number,"per_image": number,"per_video_second": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"minimum"?: number,"model_id"?: string | null,"per_1k_characters"?: number,"per_1k_input"?: number,"per_1k_output"?: number,"per_audio_minute"?: number,"per_image"?: number,"per_video_second"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: string,"minimum"?: number,"model_id"?: string | null,"per_1k_characters"?: number,"per_1k_input"?: number,"per_1k_output"?: number,"per_audio_minute"?: number,"per_image"?: number,"per_video_second"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "model_usage_weights_model_id_fkey"
      columns: ["model_id"]
isOneToOne: true
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "model_usage_weights_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"offerings": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"kind": string,"name": string,"position": number,"pricing": string | null,"updated_at": string,"value_proposition": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"kind"?: string,"name": string,"position"?: number,"pricing"?: string | null,"updated_at"?: string,"value_proposition"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"kind"?: string,"name"?: string,"position"?: number,"pricing"?: string | null,"updated_at"?: string,"value_proposition"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "offerings_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_feature_entitlements": {
                  Row: {
                    "created_at": string,"feature_key": string,"plan_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"feature_key": string,"plan_id": string
                  }
                  Update: {
                    "created_at"?: string,"feature_key"?: string,"plan_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_feature_entitlements_feature_key_fkey"
      columns: ["feature_key"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "plan_feature_entitlements_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "subscription_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_model_entitlements": {
                  Row: {
                    "created_at": string,"model_id": string,"plan_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"model_id": string,"plan_id": string
                  }
                  Update: {
                    "created_at"?: string,"model_id"?: string,"plan_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_model_entitlements_model_id_fkey"
      columns: ["model_id"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_model_entitlements_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "subscription_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "account_status": Database["public"]['Enums']["account_status"],"activated_at": string | null,"avatar_path": string | null,"bio": string | null,"brain_default": boolean,"cohort": string | null,"created_at": string,"current_workspace_id": string | null,"date_format": string,"density": string,"dictation_autosend": boolean,"display_name": string | null,"email": string,"first_name": string | null,"full_name": string,"id": string,"invitation_id": string | null,"last_name": string | null,"locale": string,"motion": string,"onboarding_completed_at": string | null,"onboarding_step": number,"platform_role": Database["public"]['Enums']["platform_role"],"preferred_model": string,"professional_role": string | null,"region": string | null,"response_length": string,"response_style": string,"speak_replies": boolean,"suspended_at": string | null,"suspended_reason": string | null,"terms_accepted_at": string | null,"terms_version": string | null,"theme": string,"time_format": string,"timezone": string | null,"updated_at": string,"usage_popups": boolean,"verified_at": string | null,"voice_auto_end": boolean,"voice_name": string | null,"waitlist_notified_at": string | null,"waitlisted_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_status"?: Database["public"]['Enums']["account_status"],"activated_at"?: string | null,"avatar_path"?: string | null,"bio"?: string | null,"brain_default"?: boolean,"cohort"?: string | null,"created_at"?: string,"current_workspace_id"?: string | null,"date_format"?: string,"density"?: string,"dictation_autosend"?: boolean,"display_name"?: string | null,"email": string,"first_name"?: string | null,"full_name"?: string,"id": string,"invitation_id"?: string | null,"last_name"?: string | null,"locale"?: string,"motion"?: string,"onboarding_completed_at"?: string | null,"onboarding_step"?: number,"platform_role"?: Database["public"]['Enums']["platform_role"],"preferred_model"?: string,"professional_role"?: string | null,"region"?: string | null,"response_length"?: string,"response_style"?: string,"speak_replies"?: boolean,"suspended_at"?: string | null,"suspended_reason"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"theme"?: string,"time_format"?: string,"timezone"?: string | null,"updated_at"?: string,"usage_popups"?: boolean,"verified_at"?: string | null,"voice_auto_end"?: boolean,"voice_name"?: string | null,"waitlist_notified_at"?: string | null,"waitlisted_at"?: string | null
                  }
                  Update: {
                    "account_status"?: Database["public"]['Enums']["account_status"],"activated_at"?: string | null,"avatar_path"?: string | null,"bio"?: string | null,"brain_default"?: boolean,"cohort"?: string | null,"created_at"?: string,"current_workspace_id"?: string | null,"date_format"?: string,"density"?: string,"dictation_autosend"?: boolean,"display_name"?: string | null,"email"?: string,"first_name"?: string | null,"full_name"?: string,"id"?: string,"invitation_id"?: string | null,"last_name"?: string | null,"locale"?: string,"motion"?: string,"onboarding_completed_at"?: string | null,"onboarding_step"?: number,"platform_role"?: Database["public"]['Enums']["platform_role"],"preferred_model"?: string,"professional_role"?: string | null,"region"?: string | null,"response_length"?: string,"response_style"?: string,"speak_replies"?: boolean,"suspended_at"?: string | null,"suspended_reason"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"theme"?: string,"time_format"?: string,"timezone"?: string | null,"updated_at"?: string,"usage_popups"?: boolean,"verified_at"?: string | null,"voice_auto_end"?: boolean,"voice_name"?: string | null,"waitlist_notified_at"?: string | null,"waitlisted_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_current_workspace_fk"
      columns: ["current_workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_invitation_fk"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "invitations"
      referencedColumns: ["id"]
    }
                  ]
                },"project_members": {
                  Row: {
                    "created_at": string,"project_id": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"project_id": string,"role"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"project_id"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_members_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"due_on": string | null,"id": string,"module": string | null,"name": string,"status": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"due_on"?: string | null,"id"?: string,"module"?: string | null,"name": string,"status"?: string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"due_on"?: string | null,"id"?: string,"module"?: string | null,"name"?: string,"status"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"provider_health": {
                  Row: {
                    "checked_at": string,"error": string | null,"kv_cache_usage": number | null,"latency_ms": number | null,"load_at": string | null,"models": (string)[] | null,"provider_id": string,"running_requests": number | null,"source": string,"status": string,"waiting_requests": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string,"error"?: string | null,"kv_cache_usage"?: number | null,"latency_ms"?: number | null,"load_at"?: string | null,"models"?: (string)[] | null,"provider_id": string,"running_requests"?: number | null,"source": string,"status": string,"waiting_requests"?: number | null
                  }
                  Update: {
                    "checked_at"?: string,"error"?: string | null,"kv_cache_usage"?: number | null,"latency_ms"?: number | null,"load_at"?: string | null,"models"?: (string)[] | null,"provider_id"?: string,"running_requests"?: number | null,"source"?: string,"status"?: string,"waiting_requests"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "provider_health_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: true
      referencedRelation: "ai_providers"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "hits": number,"key": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hits": number,"key": string,"window_start": string
                  }
                  Update: {
                    "hits"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"registration_settings": {
                  Row: {
                    "allowed_domains": (string)[],"capacity": number | null,"default_cohort": string | null,"id": boolean,"mode": Database["public"]['Enums']["registration_mode"],"registration_enabled": boolean,"updated_at": string,"updated_by": string | null,"waitlist_enabled": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "allowed_domains"?: (string)[],"capacity"?: number | null,"default_cohort"?: string | null,"id"?: boolean,"mode"?: Database["public"]['Enums']["registration_mode"],"registration_enabled"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"waitlist_enabled"?: boolean
                  }
                  Update: {
                    "allowed_domains"?: (string)[],"capacity"?: number | null,"default_cohort"?: string | null,"id"?: boolean,"mode"?: Database["public"]['Enums']["registration_mode"],"registration_enabled"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"waitlist_enabled"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "registration_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_plans": {
                  Row: {
                    "active": boolean,"billing_interval": string | null,"created_at": string,"currency": string | null,"description": string,"id": string,"is_default": boolean,"key": string,"name": string,"price_amount": number | null,"sort": number,"tier": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"billing_interval"?: string | null,"created_at"?: string,"currency"?: string | null,"description"?: string,"id"?: string,"is_default"?: boolean,"key": string,"name": string,"price_amount"?: number | null,"sort"?: number,"tier": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"billing_interval"?: string | null,"created_at"?: string,"currency"?: string | null,"description"?: string,"id"?: string,"is_default"?: boolean,"key"?: string,"name"?: string,"price_amount"?: number | null,"sort"?: number,"tier"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_plans_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_ledger": {
                  Row: {
                    "created_at": string,"credits": number,"from_included": number,"from_purchased": number,"id": number,"kind": string,"model_id": string | null,"quantities": NonNullable<Json>,"request_id": string,"reservation_id": string,"uncharged": number,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credits": number,"from_included": number,"from_purchased": number,"id"?: never,"kind": string,"model_id"?: string | null,"quantities"?: NonNullable<Json>,"request_id": string,"reservation_id": string,"uncharged": number,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"credits"?: number,"from_included"?: number,"from_purchased"?: number,"id"?: never,"kind"?: string,"model_id"?: string | null,"quantities"?: NonNullable<Json>,"request_id"?: string,"reservation_id"?: string,"uncharged"?: number,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_ledger_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_periods": {
                  Row: {
                    "created_at": string,"id": string,"period_end": string,"period_start": string,"reserved": number,"updated_at": string,"used": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"period_end": string,"period_start": string,"reserved"?: number,"updated_at"?: string,"used"?: number,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"period_end"?: string,"period_start"?: string,"reserved"?: number,"updated_at"?: string,"used"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_periods_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_policies": {
                  Row: {
                    "consumption_order": (string)[],"hourly_credits": number,"monthly_credits": number,"plan_id": string,"purchased_past_hourly": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consumption_order"?: (string)[],"hourly_credits": number,"monthly_credits": number,"plan_id": string,"purchased_past_hourly"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "consumption_order"?: (string)[],"hourly_credits"?: number,"monthly_credits"?: number,"plan_id"?: string,"purchased_past_hourly"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_policies_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: true
      referencedRelation: "subscription_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_policies_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_reservation_lots": {
                  Row: {
                    "amount": number,"lot_id": string,"reservation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"lot_id": string,"reservation_id": string
                  }
                  Update: {
                    "amount"?: number,"lot_id"?: string,"reservation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_reservation_lots_lot_id_fkey"
      columns: ["lot_id"]
isOneToOne: false
      referencedRelation: "credit_lots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_reservation_lots_reservation_id_fkey"
      columns: ["reservation_id"]
isOneToOne: false
      referencedRelation: "usage_reservations"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_reservations": {
                  Row: {
                    "charged": number | null,"consumption_order": (string)[],"counts_hourly": number,"created_at": string,"estimate": NonNullable<Json>,"estimate_credits": number,"expires_at": string,"finished_at": string | null,"held_included": number,"held_purchased": number,"id": string,"kind": string,"model_id": string | null,"period_id": string,"purchased_past_hourly": boolean,"request_id": string,"status": string,"user_id": string,"window_started_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "charged"?: number | null,"consumption_order": (string)[],"counts_hourly"?: number,"created_at"?: string,"estimate"?: NonNullable<Json>,"estimate_credits": number,"expires_at": string,"finished_at"?: string | null,"held_included"?: number,"held_purchased"?: number,"id"?: string,"kind": string,"model_id"?: string | null,"period_id": string,"purchased_past_hourly": boolean,"request_id": string,"status"?: string,"user_id": string,"window_started_at": string,"workspace_id": string
                  }
                  Update: {
                    "charged"?: number | null,"consumption_order"?: (string)[],"counts_hourly"?: number,"created_at"?: string,"estimate"?: NonNullable<Json>,"estimate_credits"?: number,"expires_at"?: string,"finished_at"?: string | null,"held_included"?: number,"held_purchased"?: number,"id"?: string,"kind"?: string,"model_id"?: string | null,"period_id"?: string,"purchased_past_hourly"?: boolean,"request_id"?: string,"status"?: string,"user_id"?: string,"window_started_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_reservations_model_id_fkey"
      columns: ["model_id"]
isOneToOne: false
      referencedRelation: "ai_models"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_reservations_period_id_fkey"
      columns: ["period_id"]
isOneToOne: false
      referencedRelation: "usage_periods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_reservations_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_reservations_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_sessions": {
                  Row: {
                    "reserved": number,"updated_at": string,"used": number,"user_id": string,"window_ends_at": string | null,"window_started_at": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "reserved"?: number,"updated_at"?: string,"used"?: number,"user_id": string,"window_ends_at"?: string | null,"window_started_at"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "reserved"?: number,"updated_at"?: string,"used"?: number,"user_id"?: string,"window_ends_at"?: string | null,"window_started_at"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_sessions_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"revoked_at": string | null,"role": Database["public"]['Enums']["workspace_role"],"token_hash": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["workspace_role"],"token_hash": string,"workspace_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role"?: Database["public"]['Enums']["workspace_role"],"token_hash"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_invitations_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_invitations_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_members": {
                  Row: {
                    "created_at": string,"role": Database["public"]['Enums']["workspace_role"],"updated_at": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["workspace_role"],"updated_at"?: string,"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["workspace_role"],"updated_at"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_members_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_quotas": {
                  Row: {
                    "created_at": string,"monthly_cost_usd": number | null,"monthly_requests": number | null,"notes": string,"updated_at": string,"updated_by": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"monthly_cost_usd"?: number | null,"monthly_requests"?: number | null,"notes"?: string,"updated_at"?: string,"updated_by"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"monthly_cost_usd"?: number | null,"monthly_requests"?: number | null,"notes"?: string,"updated_at"?: string,"updated_by"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_quotas_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_quotas_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: true
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_subscriptions": {
                  Row: {
                    "cancel_at_period_end": boolean,"canceled_at": string | null,"created_at": string,"created_by": string | null,"current_period_end": string | null,"current_period_start": string,"ended_at": string | null,"id": string,"notes": string,"plan_id": string,"provider": string | null,"provider_customer_id": string | null,"provider_subscription_id": string | null,"source": string,"status": string,"updated_at": string,"updated_by": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_at_period_end"?: boolean,"canceled_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"current_period_end"?: string | null,"current_period_start"?: string,"ended_at"?: string | null,"id"?: string,"notes"?: string,"plan_id": string,"provider"?: string | null,"provider_customer_id"?: string | null,"provider_subscription_id"?: string | null,"source": string,"status": string,"updated_at"?: string,"updated_by"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "cancel_at_period_end"?: boolean,"canceled_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"current_period_end"?: string | null,"current_period_start"?: string,"ended_at"?: string | null,"id"?: string,"notes"?: string,"plan_id"?: string,"provider"?: string | null,"provider_customer_id"?: string | null,"provider_subscription_id"?: string | null,"source"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_subscriptions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_subscriptions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "subscription_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_subscriptions_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_subscriptions_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspaces": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"plan": string,"slug": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"plan"?: string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"plan"?: string,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspaces_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "provider_usage": {
                  Row: {
                    "audio_ms": number,"characters": number,"day": string | null,"errors": number,"fallbacks": number,"images": number,"input_tokens": number,"output_tokens": number,"processing_ms": number,"provider": string,"provider_cost_usd": number | null,"provider_kind": string | null,"requests": number,"self_hosted_cost_usd": number | null,"unpriced": number,"video_ms": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "accept_workspace_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"account_deletion_check":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"acquire_inference_slot":
{ Args: { "p_provider": string,"p_ttl_seconds": number }; Returns: string
                           },
"active_member_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"adjust_credits":
{ Args: { "p_amount": number,"p_expires_at": string,"p_note": string,"p_workspace": string }; Returns: string
                           },
"admin_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_release_waitlist":
{ Args: { "p_cohort"?: string,"p_count": number }; Returns: {
              "account_status": Database["public"]['Enums']["account_status"],
"activated_at": string | null,
"avatar_path": string | null,
"bio": string | null,
"brain_default": boolean,
"cohort": string | null,
"created_at": string,
"current_workspace_id": string | null,
"date_format": string,
"density": string,
"dictation_autosend": boolean,
"display_name": string | null,
"email": string,
"first_name": string | null,
"full_name": string,
"id": string,
"invitation_id": string | null,
"last_name": string | null,
"locale": string,
"motion": string,
"onboarding_completed_at": string | null,
"onboarding_step": number,
"platform_role": Database["public"]['Enums']["platform_role"],
"preferred_model": string,
"professional_role": string | null,
"region": string | null,
"response_length": string,
"response_style": string,
"speak_replies": boolean,
"suspended_at": string | null,
"suspended_reason": string | null,
"terms_accepted_at": string | null,
"terms_version": string | null,
"theme": string,
"time_format": string,
"timezone": string | null,
"updated_at": string,
"usage_popups": boolean,
"verified_at": string | null,
"voice_auto_end": boolean,
"voice_name": string | null,
"waitlist_notified_at": string | null,
"waitlisted_at": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: false
        isSetofReturn: true
      } },
"admin_set_account_status":
{ Args: { "p_reason"?: string,"p_status": Database["public"]['Enums']["account_status"],"p_user": string }; Returns: {
              "account_status": Database["public"]['Enums']["account_status"],
"activated_at": string | null,
"avatar_path": string | null,
"bio": string | null,
"brain_default": boolean,
"cohort": string | null,
"created_at": string,
"current_workspace_id": string | null,
"date_format": string,
"density": string,
"dictation_autosend": boolean,
"display_name": string | null,
"email": string,
"first_name": string | null,
"full_name": string,
"id": string,
"invitation_id": string | null,
"last_name": string | null,
"locale": string,
"motion": string,
"onboarding_completed_at": string | null,
"onboarding_step": number,
"platform_role": Database["public"]['Enums']["platform_role"],
"preferred_model": string,
"professional_role": string | null,
"region": string | null,
"response_length": string,
"response_style": string,
"speak_replies": boolean,
"suspended_at": string | null,
"suspended_reason": string | null,
"terms_accepted_at": string | null,
"terms_version": string | null,
"theme": string,
"time_format": string,
"timezone": string | null,
"updated_at": string,
"usage_popups": boolean,
"verified_at": string | null,
"voice_auto_end": boolean,
"voice_name": string | null,
"waitlist_notified_at": string | null,
"waitlisted_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"ai_usage_breakdown":
{ Args: { "p_from": string,"p_to": string,"p_workspace"?: string }; Returns: {
              "audio_ms": number,"characters": number,"errors": number,"fallbacks": number,"images": number,"input_tokens": number,"model": string,"model_ref": string,"output_tokens": number,"processing_ms": number,"provider": string,"provider_cost_usd": number,"provider_kind": string,"requests": number,"self_hosted_cost_usd": number,"unpriced": number,"video_ms": number,"workspace_id": string
            }[]
                           },
"allocate_credits":
{ Args: { "p_hourly_left": number,"p_lots_free": number,"p_monthly_left": number,"p_need": number,"p_order": (string)[],"p_past_hourly": boolean }; Returns: Record<string, unknown>
                           },
"can_write_object":
{ Args: { "p_name": string }; Returns: boolean
                           },
"check_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"claim_ai_job":
{ Args: { "p_job": string,"p_lease_seconds": number }; Returns: {
              "api_key_id": string | null,
"attempts": number,
"created_at": string,
"deployment_fallback": boolean,
"error": string | null,
"error_code": string | null,
"finished_at": string | null,
"id": string,
"input": NonNullable<Json>,
"kind": string,
"locked_until": string | null,
"max_attempts": number,
"model_id": string | null,
"model_slug": string,
"progress": number | null,
"provider": string | null,
"provider_job_id": string | null,
"provider_kind": string | null,
"provider_model": string | null,
"request_id": string,
"requested_model": string,
"reservation_id": string | null,
"result": Json | null,
"route_id": string | null,
"run_after": string,
"started_at": string | null,
"status": string,
"updated_at": string,
"user_id": string | null,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "ai_jobs"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_due_ai_jobs":
{ Args: { "p_lease_seconds": number,"p_limit": number }; Returns: {
              "api_key_id": string | null,
"attempts": number,
"created_at": string,
"deployment_fallback": boolean,
"error": string | null,
"error_code": string | null,
"finished_at": string | null,
"id": string,
"input": NonNullable<Json>,
"kind": string,
"locked_until": string | null,
"max_attempts": number,
"model_id": string | null,
"model_slug": string,
"progress": number | null,
"provider": string | null,
"provider_job_id": string | null,
"provider_kind": string | null,
"provider_model": string | null,
"request_id": string,
"requested_model": string,
"reservation_id": string | null,
"result": Json | null,
"route_id": string | null,
"run_after": string,
"started_at": string | null,
"status": string,
"updated_at": string,
"user_id": string | null,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "ai_jobs"
        isOneToOne: false
        isSetofReturn: true
      } },
"confirm_asset_upload":
{ Args: { "p_asset": string }; Returns: {
              "bucket": string,
"created_at": string,
"file_name": string,
"id": string,
"kind": string,
"mime_type": string,
"project_id": string | null,
"size_bytes": number,
"status": string,
"storage_path": string,
"updated_at": string,
"uploaded_by": string | null,
"workspace_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"consume_rate_limit":
{ Args: { "p_key": string,"p_limit": number,"p_window_seconds": number }; Returns: boolean
                           },
"create_api_key":
{ Args: { "p_expires_at": string,"p_hash": string,"p_lookup": string,"p_models": (string)[],"p_name": string,"p_quota": number,"p_rate_limit": number,"p_rotated_from"?: string,"p_scopes": (string)[],"p_workspace": string }; Returns: string
                           },
"create_workspace":
{ Args: { "p_name": string }; Returns: string
                           },
"credits_for":
{ Args: { "p_kind": string,"p_model": string,"p_q": Json }; Returns: number
                           },
"end_user_sessions":
{ Args: { "p_user": string }; Returns: number
                           },
"expire_credit_lots":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"get_registration_policy":
{ Args: Record<PropertyKey, never>; Returns: {
              "mode": Database["public"]['Enums']["registration_mode"],"registration_enabled": boolean,"waitlist_enabled": boolean
            }[]
                           },
"grant_platform_admin":
{ Args: { "p_email": string }; Returns: string
                           },
"has_pending_workspace_invite":
{ Args: { "p_email": string }; Returns: boolean
                           },
"has_workspace_role":
{ Args: { "roles": (Database["public"]['Enums']["workspace_role"])[],"ws": string }; Returns: boolean
                           },
"hash_token":
{ Args: { "p": string }; Returns: string
                           },
"is_active_user":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_user_in_workspace":
{ Args: { "uid": string,"ws": string }; Returns: boolean
                           },
"is_workspace_member":
{ Args: { "ws": string }; Returns: boolean
                           },
"mfa_satisfied":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"my_security_events":
{ Args: Record<PropertyKey, never>; Returns: {
              "action": string,"created_at": string,"metadata": Json
            }[]
                           },
"my_sessions":
{ Args: Record<PropertyKey, never>; Returns: {
              "aal": string,"created_at": string,"id": string,"ip": string,"last_active_at": string,"user_agent": string
            }[]
                           },
"owns_conversation":
{ Args: { "cid": string }; Returns: boolean
                           },
"project_workspace":
{ Args: { "p": string }; Returns: string
                           },
"registration_refusal":
{ Args: { "p_email": string,"p_include_team"?: boolean,"p_token"?: string }; Returns: string
                           },
"registration_refusal_public":
{ Args: { "p_email": string,"p_token"?: string }; Returns: string
                           },
"release_credits":
{ Args: { "p_reservation": string }; Returns: boolean
                           },
"release_inference_slot":
{ Args: { "p_slot": string }; Returns: undefined
                           },
"remove_member":
{ Args: { "p_user": string,"p_workspace": string }; Returns: undefined
                           },
"reserve_credits":
{ Args: { "p_dry_run"?: boolean,"p_estimate": Json,"p_kind": string,"p_model": string,"p_request_id": string,"p_ttl_seconds"?: number,"p_user": string,"p_workspace": string }; Returns: Json
                           },
"resolve_account_access":
{ Args: { "p_user": string }; Returns: Database["public"]['Enums']["account_status"]
                           },
"revoke_api_key":
{ Args: { "p_key": string,"p_until"?: string }; Returns: undefined
                           },
"revoke_my_session":
{ Args: { "p_session": string }; Returns: boolean
                           },
"revoke_platform_admin":
{ Args: { "p_email": string }; Returns: string
                           },
"set_member_role":
{ Args: { "p_role": Database["public"]['Enums']["workspace_role"],"p_user": string,"p_workspace": string }; Returns: undefined
                           },
"settle_credits":
{ Args: { "p_quantities": Json,"p_reservation": string }; Returns: Json
                           },
"shares_workspace_with":
{ Args: { "other": string }; Returns: boolean
                           },
"slugify":
{ Args: { "p": string }; Returns: string
                           },
"try_uuid":
{ Args: { "p": string }; Returns: string
                           },
"workspace_entitlements":
{ Args: { "p_workspace": string }; Returns: Json
                           },
"workspace_month_usage":
{ Args: { "p_workspace": string }; Returns: {
              "cost_usd": number,"requests": number
            }[]
                           },
"workspace_period":
{ Args: { "p_workspace": string }; Returns: Record<string, unknown>
                           },
"workspace_plan_id":
{ Args: { "p_workspace": string }; Returns: string
                           },
"workspace_storage_objects":
{ Args: { "p_workspace": string }; Returns: {
              "bucket": string,"path": string
            }[]
                           },
"workspace_usage":
{ Args: { "p_user"?: string,"p_workspace": string }; Returns: Json
                           },
"workspace_usage_summary":
{ Args: { "p_from": string,"p_to": string,"p_workspace": string }; Returns: {
              "audio_ms": number,"characters": number,"errors": number,"images": number,"input_tokens": number,"modality": string,"model": string,"output_tokens": number,"requests": number,"source": string,"video_ms": number
            }[]
                           },
"write_audit":
{ Args: { "p_action": string,"p_metadata"?: Json,"p_scope": string,"p_target_id": string,"p_target_type": string,"p_workspace": string }; Returns: undefined
                           }
          }
          Enums: {
            "account_status": "pending_verification"|"active"|"waitlisted"|"suspended","platform_role": "user"|"admin","registration_mode": "open"|"controlled"|"invite_only","workspace_role": "owner"|"admin"|"member"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_status": ["pending_verification", "active", "waitlisted", "suspended"],"platform_role": ["user", "admin"],"registration_mode": ["open", "controlled", "invite_only"],"workspace_role": ["owner", "admin", "member"]
          }
        }
} as const
