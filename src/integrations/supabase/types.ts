export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      academy_audit_events: {
        Row: {
          actor_id: string;
          created_at: string;
          entity_id: string | null;
          id: string;
          operation: string;
        };
        Insert: {
          actor_id: string;
          created_at?: string;
          entity_id?: string | null;
          id?: string;
          operation: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          entity_id?: string | null;
          id?: string;
          operation?: string;
        };
        Relationships: [];
      };
      academy_checkout_requests: {
        Row: {
          amount_cents: number;
          created_at: string;
          cycle: string;
          id: string;
          plan_id: string;
          status: string;
          user_id: string;
        };
        Insert: {
          amount_cents: number;
          created_at?: string;
          cycle: string;
          id?: string;
          plan_id: string;
          status?: string;
          user_id: string;
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          cycle?: string;
          id?: string;
          plan_id?: string;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_checkout_requests_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "academy_subscription_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_checkout_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_classes: {
        Row: {
          course_id: string;
          id: string;
          revision: number;
          status: string;
          title: string;
        };
        Insert: {
          course_id: string;
          id?: string;
          revision?: number;
          status?: string;
          title: string;
        };
        Update: {
          course_id?: string;
          id?: string;
          revision?: number;
          status?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_classes_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_course_enrollments: {
        Row: {
          class_id: string | null;
          course_id: string;
          ends_at: string | null;
          id: string;
          plan_id: string | null;
          revision: number;
          starts_at: string | null;
          status: string;
          student_user_id: string;
        };
        Insert: {
          class_id?: string | null;
          course_id: string;
          ends_at?: string | null;
          id?: string;
          plan_id?: string | null;
          revision?: number;
          starts_at?: string | null;
          status?: string;
          student_user_id: string;
        };
        Update: {
          class_id?: string | null;
          course_id?: string;
          ends_at?: string | null;
          id?: string;
          plan_id?: string | null;
          revision?: number;
          starts_at?: string | null;
          status?: string;
          student_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_course_enrollments_class_id_course_id_fkey";
            columns: ["class_id", "course_id"];
            isOneToOne: false;
            referencedRelation: "academy_classes";
            referencedColumns: ["id", "course_id"];
          },
          {
            foreignKeyName: "academy_course_enrollments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_course_enrollments_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "academy_plans";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_courses: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          language: string;
          level: string;
          revision: number;
          slug: string;
          status: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description?: string;
          id?: string;
          language: string;
          level: string;
          revision?: number;
          slug: string;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          language?: string;
          level?: string;
          revision?: number;
          slug?: string;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      academy_enrollments: {
        Row: {
          course_id: string;
          created_at: string;
          id: string;
          status: string;
          student_id: string;
          teacher_id: string;
        };
        Insert: {
          course_id: string;
          created_at?: string;
          id?: string;
          status?: string;
          student_id: string;
          teacher_id: string;
        };
        Update: {
          course_id?: string;
          created_at?: string;
          id?: string;
          status?: string;
          student_id?: string;
          teacher_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_enrollments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_enrollments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_enrollments_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_lesson_progress: {
        Row: {
          completed_at: string | null;
          lesson_id: string;
          started_at: string;
          user_id: string;
          version: number;
        };
        Insert: {
          completed_at?: string | null;
          lesson_id: string;
          started_at?: string;
          user_id: string;
          version: number;
        };
        Update: {
          completed_at?: string | null;
          lesson_id?: string;
          started_at?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "academy_lesson_progress_lesson_id_version_fkey";
            columns: ["lesson_id", "version"];
            isOneToOne: false;
            referencedRelation: "academy_lesson_versions";
            referencedColumns: ["lesson_id", "version"];
          },
        ];
      };
      academy_lesson_versions: {
        Row: {
          created_at: string;
          created_by: string;
          lesson_id: string;
          snapshot: Json;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          lesson_id: string;
          snapshot: Json;
          version: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          lesson_id?: string;
          snapshot?: Json;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "academy_lesson_versions_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "academy_lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_lessons: {
        Row: {
          body: string;
          class_id: string | null;
          course_id: string;
          ended_at: string | null;
          id: string;
          kind: string;
          module_id: string;
          position: number;
          room_id: string | null;
          starts_at: string | null;
          status: string;
          teacher_user_id: string | null;
          title: string;
          transcript: string;
          updated_at: string;
          version: number;
          video_url: string | null;
        };
        Insert: {
          body?: string;
          class_id?: string | null;
          course_id: string;
          ended_at?: string | null;
          id?: string;
          kind?: string;
          module_id: string;
          position?: number;
          room_id?: string | null;
          starts_at?: string | null;
          status?: string;
          teacher_user_id?: string | null;
          title: string;
          transcript?: string;
          updated_at?: string;
          version?: number;
          video_url?: string | null;
        };
        Update: {
          body?: string;
          class_id?: string | null;
          course_id?: string;
          ended_at?: string | null;
          id?: string;
          kind?: string;
          module_id?: string;
          position?: number;
          room_id?: string | null;
          starts_at?: string | null;
          status?: string;
          teacher_user_id?: string | null;
          title?: string;
          transcript?: string;
          updated_at?: string;
          version?: number;
          video_url?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "academy_lessons_class_id_course_id_fkey";
            columns: ["class_id", "course_id"];
            isOneToOne: false;
            referencedRelation: "academy_classes";
            referencedColumns: ["id", "course_id"];
          },
          {
            foreignKeyName: "academy_lessons_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_lessons_module_id_course_id_fkey";
            columns: ["module_id", "course_id"];
            isOneToOne: false;
            referencedRelation: "academy_modules";
            referencedColumns: ["id", "course_id"];
          },
          {
            foreignKeyName: "academy_lessons_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_live_participants: {
        Row: {
          duration_seconds: number;
          id: string;
          joined_at: string;
          left_at: string | null;
          live_session_id: string;
          participant_sid: string;
          role: string;
          user_id: string;
        };
        Insert: {
          duration_seconds?: number;
          id?: string;
          joined_at: string;
          left_at?: string | null;
          live_session_id: string;
          participant_sid: string;
          role: string;
          user_id: string;
        };
        Update: {
          duration_seconds?: number;
          id?: string;
          joined_at?: string;
          left_at?: string | null;
          live_session_id?: string;
          participant_sid?: string;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_live_participants_live_session_id_fkey";
            columns: ["live_session_id"];
            isOneToOne: false;
            referencedRelation: "academy_live_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_live_sessions: {
        Row: {
          course_id: string;
          created_at: string;
          egress_id: string | null;
          ended_at: string | null;
          exercise_id: string | null;
          id: string;
          last_error: string | null;
          layout: string;
          lesson_id: string;
          livekit_room_name: string;
          minimum_minutes: number;
          operation_expires_at: string | null;
          operation_id: string;
          processed_at: string | null;
          recording_bucket: string;
          recording_bytes: number;
          recording_duration: number;
          recording_status: string;
          room_id: string;
          started_at: string | null;
          status: string;
          storage_path: string;
          teacher_id: string;
          transcript: string;
        };
        Insert: {
          course_id: string;
          created_at?: string;
          egress_id?: string | null;
          ended_at?: string | null;
          exercise_id?: string | null;
          id?: string;
          last_error?: string | null;
          layout?: string;
          lesson_id: string;
          livekit_room_name: string;
          minimum_minutes?: number;
          operation_expires_at?: string | null;
          operation_id?: string;
          processed_at?: string | null;
          recording_bucket: string;
          recording_bytes?: number;
          recording_duration?: number;
          recording_status?: string;
          room_id: string;
          started_at?: string | null;
          status?: string;
          storage_path: string;
          teacher_id: string;
          transcript?: string;
        };
        Update: {
          course_id?: string;
          created_at?: string;
          egress_id?: string | null;
          ended_at?: string | null;
          exercise_id?: string | null;
          id?: string;
          last_error?: string | null;
          layout?: string;
          lesson_id?: string;
          livekit_room_name?: string;
          minimum_minutes?: number;
          operation_expires_at?: string | null;
          operation_id?: string;
          processed_at?: string | null;
          recording_bucket?: string;
          recording_bytes?: number;
          recording_duration?: number;
          recording_status?: string;
          room_id?: string;
          started_at?: string | null;
          status?: string;
          storage_path?: string;
          teacher_id?: string;
          transcript?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_live_sessions_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_live_sessions_exercise_id_fkey";
            columns: ["exercise_id"];
            isOneToOne: false;
            referencedRelation: "assessments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_live_sessions_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: true;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_live_sessions_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: true;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_materials: {
        Row: {
          content_hash: string | null;
          extracted_text: Json | null;
          extraction_error: string | null;
          extraction_status: string;
          id: string;
          lesson_id: string;
          lesson_version: number;
          mime_type: string;
          removed_at: string | null;
          revision: number;
          size_bytes: number;
          storage_path: string | null;
        };
        Insert: {
          content_hash?: string | null;
          extracted_text?: Json | null;
          extraction_error?: string | null;
          extraction_status?: string;
          id?: string;
          lesson_id: string;
          lesson_version: number;
          mime_type: string;
          removed_at?: string | null;
          revision?: number;
          size_bytes?: number;
          storage_path?: string | null;
        };
        Update: {
          content_hash?: string | null;
          extracted_text?: Json | null;
          extraction_error?: string | null;
          extraction_status?: string;
          id?: string;
          lesson_id?: string;
          lesson_version?: number;
          mime_type?: string;
          removed_at?: string | null;
          revision?: number;
          size_bytes?: number;
          storage_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "academy_materials_lesson_id_lesson_version_fkey";
            columns: ["lesson_id", "lesson_version"];
            isOneToOne: false;
            referencedRelation: "academy_lesson_versions";
            referencedColumns: ["lesson_id", "version"];
          },
        ];
      };
      academy_meetings: {
        Row: {
          room_id: string;
          url: string;
        };
        Insert: {
          room_id: string;
          url: string;
        };
        Update: {
          room_id?: string;
          url?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_meetings_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: true;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_messages: {
        Row: {
          content: string;
          created_at: string;
          id: string;
          recipient_id: string;
          sender_id: string;
        };
        Insert: {
          content: string;
          created_at?: string;
          id?: string;
          recipient_id: string;
          sender_id: string;
        };
        Update: {
          content?: string;
          created_at?: string;
          id?: string;
          recipient_id?: string;
          sender_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_messages_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_modules: {
        Row: {
          course_id: string;
          id: string;
          position: number;
          revision: number;
          title: string;
        };
        Insert: {
          course_id: string;
          id?: string;
          position?: number;
          revision?: number;
          title: string;
        };
        Update: {
          course_id?: string;
          id?: string;
          position?: number;
          revision?: number;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_modules_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_plans: {
        Row: {
          active: boolean;
          currency: string;
          description: string;
          id: string;
          price_cents: number | null;
          revision: number;
          title: string;
        };
        Insert: {
          active?: boolean;
          currency?: string;
          description?: string;
          id?: string;
          price_cents?: number | null;
          revision?: number;
          title: string;
        };
        Update: {
          active?: boolean;
          currency?: string;
          description?: string;
          id?: string;
          price_cents?: number | null;
          revision?: number;
          title?: string;
        };
        Relationships: [];
      };
      academy_progress: {
        Row: {
          completed_at: string;
          lesson_id: string;
          user_id: string;
        };
        Insert: {
          completed_at?: string;
          lesson_id: string;
          user_id: string;
        };
        Update: {
          completed_at?: string;
          lesson_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_progress_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_records: {
        Row: {
          course_id: string | null;
          created_at: string;
          data: Json;
          id: string;
          kind: string;
          owner_id: string;
          published: boolean;
          student_id: string | null;
          title: string;
          updated_at: string;
        };
        Insert: {
          course_id?: string | null;
          created_at?: string;
          data?: Json;
          id?: string;
          kind: string;
          owner_id: string;
          published?: boolean;
          student_id?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          course_id?: string | null;
          created_at?: string;
          data?: Json;
          id?: string;
          kind?: string;
          owner_id?: string;
          published?: boolean;
          student_id?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_record_course_fk";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_records_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_records_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_subscription_plans: {
        Row: {
          annual_cents: number;
          badge_label: string;
          benefits: string[];
          cta_label: string;
          enabled: boolean;
          featured: boolean;
          id: string;
          lesson_minutes: number;
          monthly_cents: number;
          monthly_live: number;
          name: string;
          position: number;
          suggested_weekly: number;
          tagline: string;
        };
        Insert: {
          annual_cents: number;
          badge_label?: string;
          benefits: string[];
          cta_label?: string;
          enabled?: boolean;
          featured?: boolean;
          id: string;
          lesson_minutes?: number;
          monthly_cents: number;
          monthly_live: number;
          name: string;
          position?: number;
          suggested_weekly?: number;
          tagline: string;
        };
        Update: {
          annual_cents?: number;
          badge_label?: string;
          benefits?: string[];
          cta_label?: string;
          enabled?: boolean;
          featured?: boolean;
          id?: string;
          lesson_minutes?: number;
          monthly_cents?: number;
          monthly_live?: number;
          name?: string;
          position?: number;
          suggested_weekly?: number;
          tagline?: string;
        };
        Relationships: [];
      };
      academy_subscriptions: {
        Row: {
          auto_renew: boolean;
          current_period_end: string;
          current_period_start: string;
          cycle: string;
          monthly_live: number;
          plan_id: string;
          status: string;
          trial_used_at: string | null;
          user_id: string;
        };
        Insert: {
          auto_renew?: boolean;
          current_period_end: string;
          current_period_start: string;
          cycle: string;
          monthly_live: number;
          plan_id: string;
          status: string;
          trial_used_at?: string | null;
          user_id: string;
        };
        Update: {
          auto_renew?: boolean;
          current_period_end?: string;
          current_period_start?: string;
          cycle?: string;
          monthly_live?: number;
          plan_id?: string;
          status?: string;
          trial_used_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_subscriptions_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "academy_subscription_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "academy_subscriptions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academy_teaching_assignments: {
        Row: {
          active: boolean;
          class_id: string | null;
          course_id: string;
          id: string;
          revision: number;
          teacher_user_id: string;
        };
        Insert: {
          active?: boolean;
          class_id?: string | null;
          course_id: string;
          id?: string;
          revision?: number;
          teacher_user_id: string;
        };
        Update: {
          active?: boolean;
          class_id?: string | null;
          course_id?: string;
          id?: string;
          revision?: number;
          teacher_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "academy_teaching_assignments_class_id_course_id_fkey";
            columns: ["class_id", "course_id"];
            isOneToOne: false;
            referencedRelation: "academy_classes";
            referencedColumns: ["id", "course_id"];
          },
          {
            foreignKeyName: "academy_teaching_assignments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_audit_events: {
        Row: {
          actor_id: string;
          created_at: string;
          error_code: string | null;
          event: string;
          id: string;
          operation: string;
          request_id: string | null;
        };
        Insert: {
          actor_id: string;
          created_at?: string;
          error_code?: string | null;
          event: string;
          id?: string;
          operation: string;
          request_id?: string | null;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          error_code?: string | null;
          event?: string;
          id?: string;
          operation?: string;
          request_id?: string | null;
        };
        Relationships: [];
      };
      ai_configurations: {
        Row: {
          created_at: string;
          created_by: string | null;
          document: Json;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          document: Json;
          version: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          document?: Json;
          version?: number;
        };
        Relationships: [];
      };
      ai_content_chunks: {
        Row: {
          chunk_key: string;
          dimension: number;
          embedding: string;
          index_id: string;
          lesson_id: string;
          lesson_version: number;
          material_id: string | null;
          source_hash: string;
          source_id: string;
          text: string;
        };
        Insert: {
          chunk_key: string;
          dimension: number;
          embedding: string;
          index_id: string;
          lesson_id: string;
          lesson_version: number;
          material_id?: string | null;
          source_hash: string;
          source_id: string;
          text: string;
        };
        Update: {
          chunk_key?: string;
          dimension?: number;
          embedding?: string;
          index_id?: string;
          lesson_id?: string;
          lesson_version?: number;
          material_id?: string | null;
          source_hash?: string;
          source_id?: string;
          text?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_content_chunks_index_id_dimension_fkey";
            columns: ["index_id", "dimension"];
            isOneToOne: false;
            referencedRelation: "ai_content_indexes";
            referencedColumns: ["id", "dimension"];
          },
          {
            foreignKeyName: "ai_content_chunks_lesson_id_lesson_version_fkey";
            columns: ["lesson_id", "lesson_version"];
            isOneToOne: false;
            referencedRelation: "academy_lesson_versions";
            referencedColumns: ["lesson_id", "version"];
          },
        ];
      };
      ai_content_indexes: {
        Row: {
          activated_at: string | null;
          active: boolean;
          config_version: number;
          course_id: string;
          created_at: string;
          dimension: number;
          expected_chunks: number;
          fingerprint: string;
          id: string;
          job_id: string;
          model: string;
          provider: string;
          status: string;
        };
        Insert: {
          activated_at?: string | null;
          active?: boolean;
          config_version: number;
          course_id: string;
          created_at?: string;
          dimension: number;
          expected_chunks: number;
          fingerprint: string;
          id?: string;
          job_id: string;
          model: string;
          provider: string;
          status?: string;
        };
        Update: {
          activated_at?: string | null;
          active?: boolean;
          config_version?: number;
          course_id?: string;
          created_at?: string;
          dimension?: number;
          expected_chunks?: number;
          fingerprint?: string;
          id?: string;
          job_id?: string;
          model?: string;
          provider?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_content_indexes_config_version_fkey";
            columns: ["config_version"];
            isOneToOne: false;
            referencedRelation: "ai_configurations";
            referencedColumns: ["version"];
          },
          {
            foreignKeyName: "ai_content_indexes_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_content_indexes_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: true;
            referencedRelation: "ai_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_conversations: {
        Row: {
          created_at: string;
          id: string;
          next_sequence: number;
          scope: Json;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          next_sequence?: number;
          scope: Json;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          next_sequence?: number;
          scope?: Json;
          user_id?: string;
        };
        Relationships: [];
      };
      ai_domain_events: {
        Row: {
          actor_id: string;
          attempt_count: number;
          config_version: number;
          created_at: string;
          dispatch_expires_at: string | null;
          dispatch_token: string | null;
          entity_id: string;
          entity_version: number;
          error_code: string | null;
          execution_token: string | null;
          finished_at: string | null;
          id: string;
          job_id: string | null;
          lease_expires_at: string | null;
          reason: string | null;
          responsible_id: string;
          run_id: string | null;
          scope: Json;
          status: string;
          type: string;
        };
        Insert: {
          actor_id: string;
          attempt_count?: number;
          config_version: number;
          created_at?: string;
          dispatch_expires_at?: string | null;
          dispatch_token?: string | null;
          entity_id: string;
          entity_version: number;
          error_code?: string | null;
          execution_token?: string | null;
          finished_at?: string | null;
          id?: string;
          job_id?: string | null;
          lease_expires_at?: string | null;
          reason?: string | null;
          responsible_id: string;
          run_id?: string | null;
          scope: Json;
          status: string;
          type: string;
        };
        Update: {
          actor_id?: string;
          attempt_count?: number;
          config_version?: number;
          created_at?: string;
          dispatch_expires_at?: string | null;
          dispatch_token?: string | null;
          entity_id?: string;
          entity_version?: number;
          error_code?: string | null;
          execution_token?: string | null;
          finished_at?: string | null;
          id?: string;
          job_id?: string | null;
          lease_expires_at?: string | null;
          reason?: string | null;
          responsible_id?: string;
          run_id?: string | null;
          scope?: Json;
          status?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_domain_events_config_version_fkey";
            columns: ["config_version"];
            isOneToOne: false;
            referencedRelation: "ai_configurations";
            referencedColumns: ["version"];
          },
          {
            foreignKeyName: "ai_domain_events_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: true;
            referencedRelation: "ai_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_help_articles: {
        Row: {
          body: string;
          id: string;
          revision: number;
          search_document: unknown;
          slug: string;
          status: string;
          tags: string[];
          title: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          body: string;
          id: string;
          revision: number;
          search_document?: unknown;
          slug: string;
          status: string;
          tags?: string[];
          title: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          body?: string;
          id?: string;
          revision?: number;
          search_document?: unknown;
          slug?: string;
          status?: string;
          tags?: string[];
          title?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [];
      };
      ai_jobs: {
        Row: {
          actor_id: string;
          attempt_count: number;
          config_version: number;
          created_at: string;
          dispatch_expires_at: string | null;
          dispatch_token: string | null;
          error_code: string | null;
          execution_token: string | null;
          finished_at: string | null;
          id: string;
          idempotency_key: string;
          lease_expires_at: string | null;
          operation: string;
          progress: number;
          request_fingerprint: string;
          result_ref: string | null;
          run_id: string | null;
          scope: Json;
          status: string;
        };
        Insert: {
          actor_id: string;
          attempt_count?: number;
          config_version: number;
          created_at?: string;
          dispatch_expires_at?: string | null;
          dispatch_token?: string | null;
          error_code?: string | null;
          execution_token?: string | null;
          finished_at?: string | null;
          id?: string;
          idempotency_key: string;
          lease_expires_at?: string | null;
          operation: string;
          progress?: number;
          request_fingerprint: string;
          result_ref?: string | null;
          run_id?: string | null;
          scope: Json;
          status?: string;
        };
        Update: {
          actor_id?: string;
          attempt_count?: number;
          config_version?: number;
          created_at?: string;
          dispatch_expires_at?: string | null;
          dispatch_token?: string | null;
          error_code?: string | null;
          execution_token?: string | null;
          finished_at?: string | null;
          id?: string;
          idempotency_key?: string;
          lease_expires_at?: string | null;
          operation?: string;
          progress?: number;
          request_fingerprint?: string;
          result_ref?: string | null;
          run_id?: string | null;
          scope?: Json;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_jobs_config_version_fkey";
            columns: ["config_version"];
            isOneToOne: false;
            referencedRelation: "ai_configurations";
            referencedColumns: ["version"];
          },
        ];
      };
      ai_material_sources: {
        Row: {
          content_hash: string;
          id: string;
          lesson_id: string;
          lesson_version: number;
          material_id: string;
          page: number;
          text: string;
        };
        Insert: {
          content_hash: string;
          id: string;
          lesson_id: string;
          lesson_version: number;
          material_id: string;
          page: number;
          text: string;
        };
        Update: {
          content_hash?: string;
          id?: string;
          lesson_id?: string;
          lesson_version?: number;
          material_id?: string;
          page?: number;
          text?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_material_sources_lesson_id_lesson_version_fkey";
            columns: ["lesson_id", "lesson_version"];
            isOneToOne: false;
            referencedRelation: "academy_lesson_versions";
            referencedColumns: ["lesson_id", "version"];
          },
          {
            foreignKeyName: "ai_material_sources_material_id_fkey";
            columns: ["material_id"];
            isOneToOne: false;
            referencedRelation: "academy_materials";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_messages: {
        Row: {
          content: Json;
          conversation_id: string;
          created_at: string;
          id: string;
          operation_key: string | null;
          reply_to_message_id: string | null;
          role: string;
          sequence: number;
        };
        Insert: {
          content: Json;
          conversation_id: string;
          created_at?: string;
          id?: string;
          operation_key?: string | null;
          reply_to_message_id?: string | null;
          role: string;
          sequence: number;
        };
        Update: {
          content?: Json;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          operation_key?: string | null;
          reply_to_message_id?: string | null;
          role?: string;
          sequence?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ai_messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "ai_conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_messages_reply_to_message_id_conversation_id_fkey";
            columns: ["reply_to_message_id", "conversation_id"];
            isOneToOne: false;
            referencedRelation: "ai_messages";
            referencedColumns: ["id", "conversation_id"];
          },
        ];
      };
      ai_model_prices: {
        Row: {
          created_at: string;
          created_by: string;
          currency: string;
          id: string;
          input_micros_per_million: number;
          model: string;
          output_micros_per_million: number;
          provider: string;
          source: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          currency: string;
          id?: string;
          input_micros_per_million: number;
          model: string;
          output_micros_per_million: number;
          provider: string;
          source: string;
          version?: never;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          currency?: string;
          id?: string;
          input_micros_per_million?: number;
          model?: string;
          output_micros_per_million?: number;
          provider?: string;
          source?: string;
          version?: never;
        };
        Relationships: [];
      };
      ai_notifications: {
        Row: {
          access: string;
          created_at: string;
          event_id: string | null;
          id: string;
          job_id: string | null;
          message: string;
          read_at: string | null;
          recipient_id: string;
          review_id: string | null;
          scope: Json;
          title: string;
          type: string;
          url: string | null;
        };
        Insert: {
          access: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          job_id?: string | null;
          message: string;
          read_at?: string | null;
          recipient_id: string;
          review_id?: string | null;
          scope: Json;
          title: string;
          type: string;
          url?: string | null;
        };
        Update: {
          access?: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          job_id?: string | null;
          message?: string;
          read_at?: string | null;
          recipient_id?: string;
          review_id?: string | null;
          scope?: Json;
          title?: string;
          type?: string;
          url?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ai_notifications_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ai_domain_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_notifications_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "ai_jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_notifications_review_id_fkey";
            columns: ["review_id"];
            isOneToOne: false;
            referencedRelation: "assessment_grade_reviews";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_support_tickets: {
        Row: {
          conversation_id: string;
          created_at: string;
          id: string;
          operation_key: string;
          protocol: string;
          request_fingerprint: string;
          revision: number;
          shared_messages: Json;
          status: string;
          subject: string;
          summary: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          conversation_id: string;
          created_at?: string;
          id?: string;
          operation_key: string;
          protocol: string;
          request_fingerprint: string;
          revision?: number;
          shared_messages: Json;
          status?: string;
          subject: string;
          summary: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          conversation_id?: string;
          created_at?: string;
          id?: string;
          operation_key?: string;
          protocol?: string;
          request_fingerprint?: string;
          revision?: number;
          shared_messages?: Json;
          status?: string;
          subject?: string;
          summary?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_support_tickets_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "ai_conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_ticket_replies: {
        Row: {
          author_id: string;
          created_at: string;
          id: string;
          text: string;
          ticket_id: string;
        };
        Insert: {
          author_id: string;
          created_at?: string;
          id?: string;
          text: string;
          ticket_id: string;
        };
        Update: {
          author_id?: string;
          created_at?: string;
          id?: string;
          text?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_ticket_replies_ticket_id_fkey";
            columns: ["ticket_id"];
            isOneToOne: false;
            referencedRelation: "ai_support_tickets";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_usage_events: {
        Row: {
          actor_id: string;
          cost_micros: number | null;
          course_id: string | null;
          created_at: string;
          currency: string;
          duration_ms: number;
          error_code: string | null;
          estimated_cost_micros: number | null;
          id: string;
          input_tokens: number | null;
          model: string;
          operation: string;
          output_tokens: number | null;
          provider: string;
          request_id: string;
          reservation_id: string;
          status: string;
        };
        Insert: {
          actor_id: string;
          cost_micros?: number | null;
          course_id?: string | null;
          created_at?: string;
          currency: string;
          duration_ms: number;
          error_code?: string | null;
          estimated_cost_micros?: number | null;
          id?: string;
          input_tokens?: number | null;
          model: string;
          operation: string;
          output_tokens?: number | null;
          provider: string;
          request_id: string;
          reservation_id: string;
          status: string;
        };
        Update: {
          actor_id?: string;
          cost_micros?: number | null;
          course_id?: string | null;
          created_at?: string;
          currency?: string;
          duration_ms?: number;
          error_code?: string | null;
          estimated_cost_micros?: number | null;
          id?: string;
          input_tokens?: number | null;
          model?: string;
          operation?: string;
          output_tokens?: number | null;
          provider?: string;
          request_id?: string;
          reservation_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_usage_events_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_usage_events_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: true;
            referencedRelation: "ai_usage_reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_usage_reservations: {
        Row: {
          actor_id: string;
          budget_charge_micros: number | null;
          config_version: number;
          course_id: string | null;
          created_at: string;
          currency: string;
          estimated_cost_micros: number | null;
          estimated_input_tokens: number;
          execution_job_id: string | null;
          execution_token: string | null;
          final_fingerprint: string | null;
          id: string;
          lease_expires_at: string;
          max_output_tokens: number;
          model: string;
          operation: string;
          price_id: string | null;
          provider: string;
          request_fingerprint: string;
          request_id: string;
          reserved_cost_micros: number | null;
          scope: Json;
          settled_at: string | null;
          started_at: string | null;
          status: string;
          usage_day: string;
        };
        Insert: {
          actor_id: string;
          budget_charge_micros?: number | null;
          config_version: number;
          course_id?: string | null;
          created_at?: string;
          currency: string;
          estimated_cost_micros?: number | null;
          estimated_input_tokens: number;
          execution_job_id?: string | null;
          execution_token?: string | null;
          final_fingerprint?: string | null;
          id?: string;
          lease_expires_at?: string;
          max_output_tokens: number;
          model: string;
          operation: string;
          price_id?: string | null;
          provider: string;
          request_fingerprint: string;
          request_id: string;
          reserved_cost_micros?: number | null;
          scope: Json;
          settled_at?: string | null;
          started_at?: string | null;
          status?: string;
          usage_day?: string;
        };
        Update: {
          actor_id?: string;
          budget_charge_micros?: number | null;
          config_version?: number;
          course_id?: string | null;
          created_at?: string;
          currency?: string;
          estimated_cost_micros?: number | null;
          estimated_input_tokens?: number;
          execution_job_id?: string | null;
          execution_token?: string | null;
          final_fingerprint?: string | null;
          id?: string;
          lease_expires_at?: string;
          max_output_tokens?: number;
          model?: string;
          operation?: string;
          price_id?: string | null;
          provider?: string;
          request_fingerprint?: string;
          request_id?: string;
          reserved_cost_micros?: number | null;
          scope?: Json;
          settled_at?: string | null;
          started_at?: string | null;
          status?: string;
          usage_day?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_usage_reservations_config_version_fkey";
            columns: ["config_version"];
            isOneToOne: false;
            referencedRelation: "ai_configurations";
            referencedColumns: ["version"];
          },
          {
            foreignKeyName: "ai_usage_reservations_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_usage_reservations_execution_job_id_fkey";
            columns: ["execution_job_id"];
            isOneToOne: false;
            referencedRelation: "ai_jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_usage_reservations_price_id_fkey";
            columns: ["price_id"];
            isOneToOne: false;
            referencedRelation: "ai_model_prices";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_answer_keys: {
        Row: {
          answer_key: Json;
          question_id: string;
          version_id: string;
        };
        Insert: {
          answer_key: Json;
          question_id: string;
          version_id: string;
        };
        Update: {
          answer_key?: Json;
          question_id?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_answer_keys_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "assessment_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_attempts: {
        Row: {
          answered: number;
          current_review_id: string | null;
          deadline_at: string;
          finished_at: string | null;
          id: string;
          responses: Json;
          revision: number;
          seq: number;
          started_at: string;
          status: string;
          student_user_id: string;
          unanswered: number;
          version_id: string;
        };
        Insert: {
          answered?: number;
          current_review_id?: string | null;
          deadline_at: string;
          finished_at?: string | null;
          id?: string;
          responses?: Json;
          revision?: number;
          seq: number;
          started_at: string;
          status?: string;
          student_user_id: string;
          unanswered: number;
          version_id: string;
        };
        Update: {
          answered?: number;
          current_review_id?: string | null;
          deadline_at?: string;
          finished_at?: string | null;
          id?: string;
          responses?: Json;
          revision?: number;
          seq?: number;
          started_at?: string;
          status?: string;
          student_user_id?: string;
          unanswered?: number;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_attempts_current_review_id_fkey";
            columns: ["current_review_id"];
            isOneToOne: false;
            referencedRelation: "assessment_grade_reviews";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assessment_attempts_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "assessment_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_drafts: {
        Row: {
          class_id: string | null;
          course_id: string;
          created_at: string;
          doc: Json;
          id: string;
          owner_id: string;
          revision: number;
          root_id: string;
          state: string;
          updated_at: string;
        };
        Insert: {
          class_id?: string | null;
          course_id: string;
          created_at?: string;
          doc: Json;
          id: string;
          owner_id: string;
          revision: number;
          root_id: string;
          state: string;
          updated_at?: string;
        };
        Update: {
          class_id?: string | null;
          course_id?: string;
          created_at?: string;
          doc?: Json;
          id?: string;
          owner_id?: string;
          revision?: number;
          root_id?: string;
          state?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_drafts_class_id_course_id_fkey";
            columns: ["class_id", "course_id"];
            isOneToOne: false;
            referencedRelation: "academy_classes";
            referencedColumns: ["id", "course_id"];
          },
          {
            foreignKeyName: "assessment_drafts_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_grade_analyses: {
        Row: {
          attempt_id: string;
          created_at: string;
          created_by: string;
          error_code: string | null;
          id: string;
          job_id: string;
          status: string;
          version: number;
        };
        Insert: {
          attempt_id: string;
          created_at?: string;
          created_by: string;
          error_code?: string | null;
          id?: string;
          job_id: string;
          status?: string;
          version: number;
        };
        Update: {
          attempt_id?: string;
          created_at?: string;
          created_by?: string;
          error_code?: string | null;
          id?: string;
          job_id?: string;
          status?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_grade_analyses_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "assessment_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assessment_grade_analyses_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: true;
            referencedRelation: "ai_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_grade_items: {
        Row: {
          analysis_id: string;
          awarded_points: number;
          feedback: string;
          question_id: string;
          source_ids: Json;
        };
        Insert: {
          analysis_id: string;
          awarded_points: number;
          feedback: string;
          question_id: string;
          source_ids: Json;
        };
        Update: {
          analysis_id?: string;
          awarded_points?: number;
          feedback?: string;
          question_id?: string;
          source_ids?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_grade_items_analysis_id_fkey";
            columns: ["analysis_id"];
            isOneToOne: false;
            referencedRelation: "assessment_grade_analyses";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_grade_reviews: {
        Row: {
          attempt_id: string;
          based_on_revision: number;
          created_at: string;
          doc: Json;
          fingerprint: string;
          id: string;
          justification: string;
          proposal_id: string | null;
          reviewer_id: string;
          version: number;
        };
        Insert: {
          attempt_id: string;
          based_on_revision: number;
          created_at?: string;
          doc: Json;
          fingerprint: string;
          id?: string;
          justification: string;
          proposal_id?: string | null;
          reviewer_id: string;
          version: number;
        };
        Update: {
          attempt_id?: string;
          based_on_revision?: number;
          created_at?: string;
          doc?: Json;
          fingerprint?: string;
          id?: string;
          justification?: string;
          proposal_id?: string | null;
          reviewer_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_grade_reviews_attempt_id_fkey";
            columns: ["attempt_id"];
            isOneToOne: false;
            referencedRelation: "assessment_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assessment_grade_reviews_proposal_id_fkey";
            columns: ["proposal_id"];
            isOneToOne: false;
            referencedRelation: "assessment_grade_analyses";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_recipients: {
        Row: {
          student_user_id: string;
          version_id: string;
        };
        Insert: {
          student_user_id: string;
          version_id: string;
        };
        Update: {
          student_user_id?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_recipients_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "assessment_student_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_student_versions: {
        Row: {
          active: boolean;
          assessment_id: string | null;
          class_id: string | null;
          course_id: string;
          created_at: string;
          draft_id: string | null;
          id: string;
          public_doc: Json;
          version: number;
        };
        Insert: {
          active?: boolean;
          assessment_id?: string | null;
          class_id?: string | null;
          course_id: string;
          created_at?: string;
          draft_id?: string | null;
          id?: string;
          public_doc: Json;
          version: number;
        };
        Update: {
          active?: boolean;
          assessment_id?: string | null;
          class_id?: string | null;
          course_id?: string;
          created_at?: string;
          draft_id?: string | null;
          id?: string;
          public_doc?: Json;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_student_versions_assessment_id_fkey";
            columns: ["assessment_id"];
            isOneToOne: false;
            referencedRelation: "assessments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assessment_student_versions_class_id_course_id_fkey";
            columns: ["class_id", "course_id"];
            isOneToOne: false;
            referencedRelation: "academy_classes";
            referencedColumns: ["id", "course_id"];
          },
          {
            foreignKeyName: "assessment_student_versions_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assessment_student_versions_draft_id_fkey";
            columns: ["draft_id"];
            isOneToOne: false;
            referencedRelation: "assessment_drafts";
            referencedColumns: ["id"];
          },
        ];
      };
      assessment_versions: {
        Row: {
          audience: Json;
          created_by: string;
          draft_id: string;
          id: string;
          root_id: string;
          sources: Json;
          version: number;
        };
        Insert: {
          audience: Json;
          created_by: string;
          draft_id: string;
          id: string;
          root_id: string;
          sources: Json;
          version: number;
        };
        Update: {
          audience?: Json;
          created_by?: string;
          draft_id?: string;
          id?: string;
          root_id?: string;
          sources?: Json;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_versions_draft_id_fkey";
            columns: ["draft_id"];
            isOneToOne: false;
            referencedRelation: "assessment_drafts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assessment_versions_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "assessment_student_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      assessments: {
        Row: {
          created_at: string;
          doc: Json;
          id: string;
          owner_id: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          doc: Json;
          id: string;
          owner_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          doc?: Json;
          id?: string;
          owner_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      attempts: {
        Row: {
          assessment_id: string;
          earned: number | null;
          feedback: string | null;
          finished_at: string | null;
          id: string;
          pending: boolean;
          released_at: string | null;
          responses: Json;
          reviewer_id: string | null;
          score: number | null;
          seq: number;
          started_at: string;
          student_key: string;
        };
        Insert: {
          assessment_id: string;
          earned?: number | null;
          feedback?: string | null;
          finished_at?: string | null;
          id?: string;
          pending?: boolean;
          released_at?: string | null;
          responses?: Json;
          reviewer_id?: string | null;
          score?: number | null;
          seq?: number;
          started_at?: string;
          student_key: string;
        };
        Update: {
          assessment_id?: string;
          earned?: number | null;
          feedback?: string | null;
          finished_at?: string | null;
          id?: string;
          pending?: boolean;
          released_at?: string | null;
          responses?: Json;
          reviewer_id?: string | null;
          score?: number | null;
          seq?: number;
          started_at?: string;
          student_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attempts_assessment_id_fkey";
            columns: ["assessment_id"];
            isOneToOne: false;
            referencedRelation: "assessments";
            referencedColumns: ["id"];
          },
        ];
      };
      bookings: {
        Row: {
          created_at: string;
          id: string;
          room_id: string;
          student_key: string;
          subscription_month: string | null;
        };
        Insert: {
          created_at?: string;
          id?: string;
          room_id: string;
          student_key: string;
          subscription_month?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          room_id?: string;
          student_key?: string;
          subscription_month?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string;
          id: string;
          preferences: Json;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string;
          id: string;
          preferences?: Json;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string;
          id?: string;
          preferences?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      rooms: {
        Row: {
          capacity: number;
          closed: boolean;
          course_id: string | null;
          created_at: string;
          custom: boolean;
          date_label: string;
          descr: string | null;
          duration_minutes: number;
          id: string;
          lang: string;
          lesson_id: string | null;
          level: string;
          live: boolean;
          owner_id: string | null;
          prof: string;
          seats: number;
          teacher_level: string;
          teacher_photo_url: string;
          theme: string | null;
          time: string;
          updated_at: string;
        };
        Insert: {
          capacity?: number;
          closed?: boolean;
          course_id?: string | null;
          created_at?: string;
          custom?: boolean;
          date_label?: string;
          descr?: string | null;
          duration_minutes?: number;
          id: string;
          lang: string;
          lesson_id?: string | null;
          level: string;
          live?: boolean;
          owner_id?: string | null;
          prof: string;
          seats?: number;
          teacher_level?: string;
          teacher_photo_url?: string;
          theme?: string | null;
          time?: string;
          updated_at?: string;
        };
        Update: {
          capacity?: number;
          closed?: boolean;
          course_id?: string | null;
          created_at?: string;
          custom?: boolean;
          date_label?: string;
          descr?: string | null;
          duration_minutes?: number;
          id?: string;
          lang?: string;
          lesson_id?: string | null;
          level?: string;
          live?: boolean;
          owner_id?: string | null;
          prof?: string;
          seats?: number;
          teacher_level?: string;
          teacher_photo_url?: string;
          theme?: string | null;
          time?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rooms_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rooms_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "academy_records";
            referencedColumns: ["id"];
          },
        ];
      };
      students: {
        Row: {
          avg: number;
          course: string;
          created_at: string;
          freq: number;
          id: string;
          level: string;
          name: string;
          owner_id: string | null;
          pct: number;
          updated_at: string;
        };
        Insert: {
          avg?: number;
          course: string;
          created_at?: string;
          freq?: number;
          id: string;
          level: string;
          name: string;
          owner_id?: string | null;
          pct?: number;
          updated_at?: string;
        };
        Update: {
          avg?: number;
          course?: string;
          created_at?: string;
          freq?: number;
          id?: string;
          level?: string;
          name?: string;
          owner_id?: string | null;
          pct?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      academy_authorize_scope: {
        Args: { p_access: string; p_actor: string; p_scope: Json };
        Returns: boolean;
      };
      academy_catalog_page: {
        Args: {
          p_actor: string;
          p_course?: string;
          p_cursor?: string;
          p_limit?: number;
        };
        Returns: Json;
      };
      academy_complete_lesson: {
        Args: { p_actor: string; p_lesson: string; p_version: number };
        Returns: Json;
      };
      academy_legacy_attempts: { Args: { p_actor: string }; Returns: Json };
      academy_material_authorized: {
        Args: { p_actor: string; p_id: string; p_teach?: boolean };
        Returns: {
          content_hash: string | null;
          extracted_text: Json | null;
          extraction_error: string | null;
          extraction_status: string;
          id: string;
          lesson_id: string;
          lesson_version: number;
          mime_type: string;
          removed_at: string | null;
          revision: number;
          size_bytes: number;
          storage_path: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "academy_materials";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      academy_material_extract_state: {
        Args: {
          p_actor: string;
          p_error?: string;
          p_hash?: string;
          p_job: string;
          p_material: string;
          p_pages?: Json;
          p_revision: number;
          p_token: string;
        };
        Returns: undefined;
      };
      academy_material_remove: {
        Args: { p_actor: string; p_id: string };
        Returns: undefined;
      };
      academy_material_upload: {
        Args: {
          p_actor: string;
          p_lesson: string;
          p_mime: string;
          p_size: number;
        };
        Returns: {
          content_hash: string | null;
          extracted_text: Json | null;
          extraction_error: string | null;
          extraction_status: string;
          id: string;
          lesson_id: string;
          lesson_version: number;
          mime_type: string;
          removed_at: string | null;
          revision: number;
          size_bytes: number;
          storage_path: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "academy_materials";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      academy_people: {
        Args: {
          p_actor: string;
          p_role: Database["public"]["Enums"]["app_role"];
        };
        Returns: Json;
      };
      academy_remove_legacy: {
        Args: { p_actor: string; p_assessment: string };
        Returns: undefined;
      };
      academy_review_legacy_attempt: {
        Args: {
          p_actor: string;
          p_assessment: string;
          p_feedback: string;
          p_score: number;
          p_seq: number;
          p_student: string;
        };
        Returns: Json;
      };
      academy_save_catalog: {
        Args: {
          p_actor: string;
          p_entity: string;
          p_expected: number;
          p_record: Json;
        };
        Returns: Json;
      };
      academy_save_legacy: {
        Args: { p_actor: string; p_doc: Json };
        Returns: Json;
      };
      academy_save_legacy_attempt: {
        Args: {
          p_actor: string;
          p_assessment: string;
          p_finish: boolean;
          p_responses: Json;
          p_seq: number;
        };
        Returns: Json;
      };
      academy_set_teacher: {
        Args: { p_actor: string; p_enabled: boolean; p_user: string };
        Returns: undefined;
      };
      academy_student_assessments: { Args: { p_actor: string }; Returns: Json };
      academy_transition_lesson: {
        Args: {
          p_actor: string;
          p_expected: number;
          p_lesson: string;
          p_transition: string;
        };
        Returns: Json;
      };
      academy_write_legacy_attempt: {
        Args: {
          p_actor: string;
          p_assessment: string;
          p_attempt: string;
          p_finish: boolean;
          p_responses: Json;
        };
        Returns: Json;
      };
      ai_activate_content_index: {
        Args: { p_actor: string; p_job: string; p_token: string };
        Returns: string;
      };
      ai_assert_automation_job: { Args: { p_job: string }; Returns: boolean };
      ai_assert_job_execution: {
        Args: {
          p_actor: string;
          p_job: string;
          p_lock?: boolean;
          p_token: string;
        };
        Returns: boolean;
      };
      ai_authorized_content_indexes: {
        Args: { p_actor: string; p_course?: string; p_limit?: number };
        Returns: {
          activated_at: string | null;
          active: boolean;
          config_version: number;
          course_id: string;
          created_at: string;
          dimension: number;
          expected_chunks: number;
          fingerprint: string;
          id: string;
          job_id: string;
          model: string;
          provider: string;
          status: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "ai_content_indexes";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      ai_bind_usage_execution: {
        Args: { p_actor: string; p_id: string; p_job: string; p_token: string };
        Returns: boolean;
      };
      ai_cancel_unfinished_job: {
        Args: { p_actor: string; p_error: string; p_id: string };
        Returns: Json;
      };
      ai_change_provider_secret: {
        Args: { p_actor: string; p_provider: string; p_secret?: string };
        Returns: boolean;
      };
      ai_claim_dispatch: { Args: { p_id: string }; Returns: string };
      ai_claim_domain_event: { Args: { p_id: string }; Returns: Json };
      ai_claim_event_dispatch: { Args: { p_id: string }; Returns: string };
      ai_claim_job: { Args: { p_id: string }; Returns: Json };
      ai_course_fingerprint: {
        Args: { p_actor: string; p_course: string };
        Returns: string;
      };
      ai_create_support_ticket: {
        Args: { p_actor: string; p_messages: Json; p_request: Json };
        Returns: string;
      };
      ai_enqueue_job: {
        Args: { p_actor: string; p_config: number; p_request: Json };
        Returns: Json;
      };
      ai_enqueue_support_message: {
        Args: {
          p_actor: string;
          p_config: number;
          p_conversation: string;
          p_key: string;
          p_text: string;
        };
        Returns: Json;
      };
      ai_finish_domain_event: {
        Args: {
          p_error?: string;
          p_id: string;
          p_reason?: string;
          p_status: string;
          p_token: string;
        };
        Returns: boolean;
      };
      ai_finish_job: {
        Args: {
          p_error: string;
          p_id: string;
          p_result: string;
          p_retry: boolean;
          p_token: string;
        };
        Returns: Json;
      };
      ai_index_manifest: {
        Args: { p_actor: string; p_job: string };
        Returns: Json;
      };
      ai_index_progress: {
        Args: {
          p_actor: string;
          p_job: string;
          p_progress: number;
          p_token: string;
        };
        Returns: undefined;
      };
      ai_internal_configuration: { Args: { p_version?: number }; Returns: Json };
      ai_list_activity: {
        Args: { p_actor: string; p_cursor?: Json; p_limit: number };
        Returns: Json;
      };
      ai_mark_notification_read: {
        Args: { p_actor: string; p_id: string };
        Returns: undefined;
      };
      ai_persist_support_answer: {
        Args: {
          p_actor: string;
          p_answer: Json;
          p_conversation: string;
          p_job: string;
          p_target: string;
          p_token: string;
        };
        Returns: string;
      };
      ai_prepare_content_index: {
        Args: {
          p_actor: string;
          p_fingerprint: string;
          p_job: string;
          p_plan: Json;
        };
        Returns: Json;
      };
      ai_read_provider_secret: {
        Args: { p_provider: string; p_version: number };
        Returns: string;
      };
      ai_recommendation_candidates: {
        Args: {
          p_actor: string;
          p_lessons?: string[];
          p_use_progress?: boolean;
        };
        Returns: Json;
      };
      ai_record_connection: {
        Args: { p_actor: string; p_connection: Json; p_version: number };
        Returns: Json;
      };
      ai_record_dispatch: {
        Args: { p_id: string; p_run: string; p_token: string };
        Returns: boolean;
      };
      ai_record_event_dispatch: {
        Args: { p_id: string; p_run?: string; p_token: string };
        Returns: boolean;
      };
      ai_recover_dispatch: {
        Args: { p_id: string; p_run: string };
        Returns: boolean;
      };
      ai_recover_event_dispatch: {
        Args: { p_id: string; p_run: string };
        Returns: boolean;
      };
      ai_recover_interrupted_usage: { Args: { p_job: string }; Returns: number };
      ai_reject_job: {
        Args: { p_error: string; p_id: string };
        Returns: boolean;
      };
      ai_release_usage: { Args: { p_id: string }; Returns: boolean };
      ai_reserve_usage: {
        Args: { p_actor: string; p_request: Json };
        Returns: Json;
      };
      ai_retry_job: { Args: { p_actor: string; p_id: string }; Returns: Json };
      ai_save_configuration: {
        Args: { p_actor: string; p_document: Json; p_expected: number };
        Returns: Json;
      };
      ai_save_content_chunk: {
        Args: {
          p_actor: string;
          p_job: string;
          p_key: string;
          p_token: string;
          p_vector: string;
        };
        Returns: undefined;
      };
      ai_save_help_article: {
        Args: { p_actor: string; p_doc: Json };
        Returns: Json;
      };
      ai_search_content: {
        Args: { p_index: string; p_limit?: number; p_vector: string };
        Returns: Json;
      };
      ai_search_content_worker: {
        Args: {
          p_actor: string;
          p_index: string;
          p_limit?: number;
          p_vector: string;
        };
        Returns: Json;
      };
      ai_search_material_content: {
        Args: { p_index: string; p_limit?: number; p_vector: string };
        Returns: Json;
      };
      ai_search_material_content_worker: {
        Args: {
          p_actor: string;
          p_index: string;
          p_limit?: number;
          p_vector: string;
        };
        Returns: Json;
      };
      ai_set_model_price: {
        Args: { p_actor: string; p_price: Json };
        Returns: Json;
      };
      ai_settle_usage: {
        Args: { p_actual: Json; p_id: string };
        Returns: boolean;
      };
      ai_start_usage: {
        Args: { p_actor: string; p_id: string };
        Returns: boolean;
      };
      ai_support_context: {
        Args: { p_actor: string; p_master?: boolean; p_sections?: string[] };
        Returns: Json;
      };
      ai_update_support_ticket: {
        Args: {
          p_actor: string;
          p_reply?: string;
          p_revision: number;
          p_status?: string;
          p_ticket: string;
        };
        Returns: string;
      };
      ai_usage_metrics: {
        Args: { p_actor: string; p_filter: Json };
        Returns: Json;
      };
      assessment_begin_analysis: {
        Args: {
          p_actor: string;
          p_attempt: string;
          p_initial: Json;
          p_job: string;
          p_token: string;
        };
        Returns: Json;
      };
      assessment_claim_deadline: {
        Args: { p_actor: string; p_id: string };
        Returns: Json;
      };
      assessment_close_expired: { Args: { p_id: string }; Returns: undefined };
      assessment_close_expired_batch: {
        Args: { p_limit?: number };
        Returns: number;
      };
      assessment_complete_analysis: {
        Args: {
          p_actor: string;
          p_analysis: string;
          p_job: string;
          p_token: string;
        };
        Returns: Json;
      };
      assessment_deadline_state: { Args: { p_id: string }; Returns: Json };
      assessment_fail_analysis: {
        Args: {
          p_actor: string;
          p_analysis: string;
          p_error: string;
          p_token: string;
        };
        Returns: undefined;
      };
      assessment_finish_attempt: {
        Args: { p_actor: string; p_expected: number; p_id: string };
        Returns: Json;
      };
      assessment_generated_result: {
        Args: { p_actor: string; p_job: string };
        Returns: string;
      };
      assessment_generation_payload: {
        Args: {
          p_actor: string;
          p_key: string;
          p_operation: string;
          p_request: Json;
        };
        Returns: Json;
      };
      assessment_get_attempt: {
        Args: { p_actor: string; p_id: string };
        Returns: Json;
      };
      assessment_grading_context: {
        Args: { p_actor: string; p_attempt: string };
        Returns: Json;
      };
      assessment_objective_data: { Args: { p_version: string }; Returns: Json };
      assessment_public_version: {
        Args: { p_actor: string; p_id: string };
        Returns: Json;
      };
      assessment_publish: {
        Args: {
          p_actor: string;
          p_audience: Json;
          p_draft: string;
          p_expected: number;
        };
        Returns: Json;
      };
      assessment_record_deadline: {
        Args: { p_id: string; p_run: string; p_token: string };
        Returns: undefined;
      };
      assessment_release_grade: {
        Args: {
          p_actor: string;
          p_attempt: string;
          p_awarded: Json;
          p_expected: number;
          p_feedback: string;
          p_justification: string;
          p_objective: Json;
          p_proposal: string;
        };
        Returns: Json;
      };
      assessment_released_result: {
        Args: { p_actor: string; p_attempt: string };
        Returns: Json;
      };
      assessment_save_analysis_item: {
        Args: {
          p_actor: string;
          p_analysis: string;
          p_item: Json;
          p_job: string;
          p_token: string;
        };
        Returns: Json;
      };
      assessment_save_answers: {
        Args: {
          p_actor: string;
          p_edits: Json;
          p_expected: number;
          p_id: string;
        };
        Returns: Json;
      };
      assessment_save_draft: {
        Args: { p_actor: string; p_doc: Json };
        Returns: Json;
      };
      assessment_save_generated: {
        Args: {
          p_actor: string;
          p_base: string;
          p_doc: Json;
          p_expected: number;
          p_job: string;
          p_token: string;
        };
        Returns: Json;
      };
      assessment_start_attempt: {
        Args: { p_actor: string; p_version: string };
        Returns: Json;
      };
      assessment_student_library: {
        Args: {
          p_actor: string;
          p_course?: string;
          p_cursor?: string;
          p_lesson?: string;
          p_limit?: number;
          p_version?: string;
        };
        Returns: Json;
      };
      assessment_teacher_attempts: {
        Args: {
          p_actor: string;
          p_cursor?: string;
          p_limit?: number;
          p_version: string;
        };
        Returns: Json;
      };
      assessment_teacher_draft: {
        Args: { p_actor: string; p_id: string };
        Returns: Json;
      };
      assessment_teacher_library: {
        Args: {
          p_actor: string;
          p_course?: string;
          p_cursor?: string;
          p_lesson?: string;
          p_limit?: number;
        };
        Returns: Json;
      };
      assessment_teacher_publication: {
        Args: { p_actor: string; p_draft: string };
        Returns: Json;
      };
      begin_academy_subscription: {
        Args: { billing_cycle: string; plan_key: string };
        Returns: Json;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      save_academy_room: { Args: { room_doc: Json }; Returns: undefined };
      set_academy_role: {
        Args: {
          acting_user: string;
          new_role: Database["public"]["Enums"]["app_role"];
          target_user: string;
        };
        Returns: undefined;
      };
      vyron_ai_credential: {
        Args: { action: string; new_key?: string };
        Returns: Json;
      };
      vyron_brevo_credential: {
        Args: { action: string; new_key?: string };
        Returns: Json;
      };
      vyron_brevo_delivery_status: {
        Args: { new_enabled?: boolean; new_installed?: boolean };
        Returns: Json;
      };
      vyron_livekit_begin: {
        Args: {
          actor: string;
          bucket: string;
          min_minutes: number;
          recording: boolean;
          recording_layout: string;
          target_room: string;
        };
        Returns: Json;
      };
      vyron_livekit_config: {
        Args: { action: string; patch?: Json };
        Returns: Json;
      };
      vyron_livekit_event: { Args: { payload: Json }; Returns: Json };
      vyron_notification_claim: { Args: { batch_size?: number }; Returns: Json };
      vyron_notification_finish: {
        Args: {
          failure_code?: string;
          notification_id: string;
          outcome: string;
          provider_message_id?: string;
          token: string;
        };
        Returns: boolean;
      };
      vyron_notification_health: {
        Args: { failure_code: string };
        Returns: undefined;
      };
      vyron_notification_settings: { Args: { active?: boolean }; Returns: Json };
    };
    Enums: {
      app_role: "aluno" | "professor" | "admin";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["aluno", "professor", "admin"],
    },
  },
} as const;
