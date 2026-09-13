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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      achievements: {
        Row: {
          description_de: string
          icon: string
          id: string
          name_ar: string
          name_de: string
          xp_reward: number
        }
        Insert: {
          description_de: string
          icon: string
          id: string
          name_ar: string
          name_de: string
          xp_reward?: number
        }
        Update: {
          description_de?: string
          icon?: string
          id?: string
          name_ar?: string
          name_de?: string
          xp_reward?: number
        }
        Relationships: []
      }
      admin_flags: {
        Row: {
          created_at: string
          is_admin: boolean
          user_id: string
        }
        Insert: {
          created_at?: string
          is_admin?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          is_admin?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_flags_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      answer_guesses: {
        Row: {
          answer_id: string
          created_at: string
          guessed_user_id: string
          guesser_id: string
          id: string
          room_id: string
          round_number: number
        }
        Insert: {
          answer_id: string
          created_at?: string
          guessed_user_id: string
          guesser_id: string
          id?: string
          room_id: string
          round_number: number
        }
        Update: {
          answer_id?: string
          created_at?: string
          guessed_user_id?: string
          guesser_id?: string
          id?: string
          room_id?: string
          round_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "answer_guesses_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_guesses_guessed_user_id_fkey"
            columns: ["guessed_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_guesses_guesser_id_fkey"
            columns: ["guesser_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_guesses_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      answers: {
        Row: {
          created_at: string
          guest_name: string | null
          id: string
          is_flagged: boolean
          is_winner: boolean
          language: Database["public"]["Enums"]["language_code"]
          moderated: boolean
          question_id: string
          report_count: number
          room_id: string | null
          style: Database["public"]["Enums"]["answer_style"] | null
          text: string
          user_id: string | null
          vote_count: number
          xp_earned: number
        }
        Insert: {
          created_at?: string
          guest_name?: string | null
          id?: string
          is_flagged?: boolean
          is_winner?: boolean
          language?: Database["public"]["Enums"]["language_code"]
          moderated?: boolean
          question_id: string
          report_count?: number
          room_id?: string | null
          style?: Database["public"]["Enums"]["answer_style"] | null
          text: string
          user_id?: string | null
          vote_count?: number
          xp_earned?: number
        }
        Update: {
          created_at?: string
          guest_name?: string | null
          id?: string
          is_flagged?: boolean
          is_winner?: boolean
          language?: Database["public"]["Enums"]["language_code"]
          moderated?: boolean
          question_id?: string
          report_count?: number
          room_id?: string | null
          style?: Database["public"]["Enums"]["answer_style"] | null
          text?: string
          user_id?: string | null
          vote_count?: number
          xp_earned?: number
        }
        Relationships: [
          {
            foreignKeyName: "answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answers_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      banned_words: {
        Row: {
          id: string
          word: string
        }
        Insert: {
          id?: string
          word: string
        }
        Update: {
          id?: string
          word?: string
        }
        Relationships: []
      }
      blocked_users: {
        Row: {
          blocked_user_id: string
          blocker_user_id: string
          created_at: string
          id: string
        }
        Insert: {
          blocked_user_id: string
          blocker_user_id: string
          created_at?: string
          id?: string
        }
        Update: {
          blocked_user_id?: string
          blocker_user_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocked_users_blocked_user_id_fkey"
            columns: ["blocked_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blocked_users_blocker_user_id_fkey"
            columns: ["blocker_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_reports: {
        Row: {
          comment_id: string
          created_at: string
          id: string
          note: string | null
          reason: Database["public"]["Enums"]["report_reason"]
          reporter_id: string | null
          status: string
        }
        Insert: {
          comment_id: string
          created_at?: string
          id?: string
          note?: string | null
          reason: Database["public"]["Enums"]["report_reason"]
          reporter_id?: string | null
          status?: string
        }
        Update: {
          comment_id?: string
          created_at?: string
          id?: string
          note?: string | null
          reason?: Database["public"]["Enums"]["report_reason"]
          reporter_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_reports_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          answer_id: string
          created_at: string
          guest_name: string | null
          id: string
          is_flagged: boolean
          report_count: number
          text: string
          user_id: string | null
        }
        Insert: {
          answer_id: string
          created_at?: string
          guest_name?: string | null
          id?: string
          is_flagged?: boolean
          report_count?: number
          text: string
          user_id?: string | null
        }
        Update: {
          answer_id?: string
          created_at?: string
          guest_name?: string | null
          id?: string
          is_flagged?: boolean
          report_count?: number
          text?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comments_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      couple_agreements: {
        Row: {
          agreed: boolean
          bonus_awarded: boolean
          created_at: string
          id: string
          room_id: string
          round_number: number
          user_id: string
        }
        Insert: {
          agreed: boolean
          bonus_awarded?: boolean
          created_at?: string
          id?: string
          room_id: string
          round_number: number
          user_id: string
        }
        Update: {
          agreed?: boolean
          bonus_awarded?: boolean
          created_at?: string
          id?: string
          room_id?: string
          round_number?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "couple_agreements_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      couple_loves: {
        Row: {
          created_at: string
          loved_user_ids: string[]
          question_id: string
          room_id: string
          xp_awarded: boolean
        }
        Insert: {
          created_at?: string
          loved_user_ids?: string[]
          question_id: string
          room_id: string
          xp_awarded?: boolean
        }
        Update: {
          created_at?: string
          loved_user_ids?: string[]
          question_id?: string
          room_id?: string
          xp_awarded?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "couple_loves_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "couple_loves_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_question_log: {
        Row: {
          daily_date: string
          question_id: string
        }
        Insert: {
          daily_date: string
          question_id: string
        }
        Update: {
          daily_date?: string
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_question_log_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_stats: {
        Row: {
          brave_count: number
          date: string
          empathy_count: number
          funny_count: number
          honest_count: number
          question_id: string | null
          top_answer_id: string | null
          total_answers: number
        }
        Insert: {
          brave_count?: number
          date: string
          empathy_count?: number
          funny_count?: number
          honest_count?: number
          question_id?: string | null
          top_answer_id?: string | null
          total_answers?: number
        }
        Update: {
          brave_count?: number
          date?: string
          empathy_count?: number
          funny_count?: number
          honest_count?: number
          question_id?: string | null
          top_answer_id?: string | null
          total_answers?: number
        }
        Relationships: [
          {
            foreignKeyName: "daily_stats_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_stats_top_answer_id_fkey"
            columns: ["top_answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
        ]
      }
      follows: {
        Row: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
        }
        Insert: {
          created_at?: string
          follower_id: string
          following_id: string
          id?: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          following_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "follows_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follows_following_id_fkey"
            columns: ["following_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      guessme_predictions: {
        Row: {
          created_at: string
          id: string
          is_correct: boolean | null
          prediction_text: string
          predictor_id: string
          room_id: string
          round_number: number
        }
        Insert: {
          created_at?: string
          id?: string
          is_correct?: boolean | null
          prediction_text: string
          predictor_id: string
          room_id: string
          round_number: number
        }
        Update: {
          created_at?: string
          id?: string
          is_correct?: boolean | null
          prediction_text?: string
          predictor_id?: string
          room_id?: string
          round_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "guessme_predictions_predictor_id_fkey"
            columns: ["predictor_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guessme_predictions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      guessme_rounds: {
        Row: {
          created_at: string
          id: string
          room_id: string
          round_number: number
          target_answer_id: string | null
          target_user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          room_id: string
          round_number: number
          target_answer_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          room_id?: string
          round_number?: number
          target_answer_id?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "guessme_rounds_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guessme_rounds_target_answer_id_fkey"
            columns: ["target_answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guessme_rounds_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      impostor_rounds: {
        Row: {
          created_at: string
          id: string
          impostor_user_id: string | null
          pair_id: string
          room_id: string
          round_number: number
        }
        Insert: {
          created_at?: string
          id?: string
          impostor_user_id?: string | null
          pair_id: string
          room_id: string
          round_number: number
        }
        Update: {
          created_at?: string
          id?: string
          impostor_user_id?: string | null
          pair_id?: string
          room_id?: string
          round_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "impostor_rounds_impostor_user_id_fkey"
            columns: ["impostor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impostor_rounds_pair_id_fkey"
            columns: ["pair_id"]
            isOneToOne: false
            referencedRelation: "question_pairs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impostor_rounds_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      impostor_votes: {
        Row: {
          created_at: string
          id: string
          room_id: string
          round_number: number
          suspected_user_id: string
          voter_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          room_id: string
          round_number: number
          suspected_user_id: string
          voter_id: string
        }
        Update: {
          created_at?: string
          id?: string
          room_id?: string
          round_number?: number
          suspected_user_id?: string
          voter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "impostor_votes_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impostor_votes_suspected_user_id_fkey"
            columns: ["suspected_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impostor_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_answers: {
        Row: {
          answer_text: string
          created_at: string
          id: string
          journey_id: string
          question_index: number
          user_id: string
        }
        Insert: {
          answer_text: string
          created_at?: string
          id?: string
          journey_id: string
          question_index: number
          user_id: string
        }
        Update: {
          answer_text?: string
          created_at?: string
          id?: string
          journey_id?: string
          question_index?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_answers_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "journeys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_answers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_progress: {
        Row: {
          badge_awarded: boolean
          completed_at: string | null
          created_at: string
          current_question_index: number
          id: string
          journey_id: string
          user_id: string
          xp_awarded: boolean
        }
        Insert: {
          badge_awarded?: boolean
          completed_at?: string | null
          created_at?: string
          current_question_index?: number
          id?: string
          journey_id: string
          user_id: string
          xp_awarded?: boolean
        }
        Update: {
          badge_awarded?: boolean
          completed_at?: string | null
          created_at?: string
          current_question_index?: number
          id?: string
          journey_id?: string
          user_id?: string
          xp_awarded?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "journey_progress_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "journeys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_questions: {
        Row: {
          created_at: string
          id: string
          journey_id: string
          order_index: number
          question_ar: string
          question_de: string
          question_en: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          journey_id: string
          order_index: number
          question_ar: string
          question_de: string
          question_en?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          journey_id?: string
          order_index?: number
          question_ar?: string
          question_de?: string
          question_en?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "journey_questions_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "journeys"
            referencedColumns: ["id"]
          },
        ]
      }
      journeys: {
        Row: {
          color: string
          created_at: string
          description_ar: string
          description_de: string
          description_en: string | null
          icon: string
          id: string
          is_active: boolean
          order_index: number
          title_ar: string
          title_de: string
          title_en: string | null
          total_questions: number
        }
        Insert: {
          color: string
          created_at?: string
          description_ar: string
          description_de: string
          description_en?: string | null
          icon: string
          id?: string
          is_active?: boolean
          order_index: number
          title_ar: string
          title_de: string
          title_en?: string | null
          total_questions: number
        }
        Update: {
          color?: string
          created_at?: string
          description_ar?: string
          description_de?: string
          description_en?: string | null
          icon?: string
          id?: string
          is_active?: boolean
          order_index?: number
          title_ar?: string
          title_de?: string
          title_en?: string | null
          total_questions?: number
        }
        Relationships: []
      }
      level_thresholds: {
        Row: {
          level: number
          title_ar: string
          title_de: string
          xp_required: number
        }
        Insert: {
          level: number
          title_ar: string
          title_de: string
          xp_required: number
        }
        Update: {
          level?: number
          title_ar?: string
          title_de?: string
          xp_required?: number
        }
        Relationships: []
      }
      notifications: {
        Row: {
          actor_user_id: string
          answer_id: string | null
          comment_id: string | null
          created_at: string
          id: string
          is_read: boolean
          recipient_user_id: string
          type: string
        }
        Insert: {
          actor_user_id: string
          answer_id?: string | null
          comment_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          recipient_user_id: string
          type: string
        }
        Update: {
          actor_user_id?: string
          answer_id?: string | null
          comment_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          recipient_user_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_recipient_user_id_fkey"
            columns: ["recipient_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      push_registration_log: {
        Row: {
          created_at: string
          error_text: string | null
          id: string
          outcome: string
          platform: string
          user_id: string
        }
        Insert: {
          created_at?: string
          error_text?: string | null
          id?: string
          outcome: string
          platform: string
          user_id: string
        }
        Update: {
          created_at?: string
          error_text?: string | null
          id?: string
          outcome?: string
          platform?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_registration_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      push_tokens: {
        Row: {
          created_at: string
          expo_push_token: string
          id: string
          platform: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expo_push_token: string
          id?: string
          platform: string
          user_id: string
        }
        Update: {
          created_at?: string
          expo_push_token?: string
          id?: string
          platform?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      question_pairs: {
        Row: {
          category: string | null
          created_at: string
          difficulty: string
          id: string
          is_active: boolean
          question_a_id: string
          question_b_id: string
        }
        Insert: {
          category?: string | null
          created_at?: string
          difficulty?: string
          id?: string
          is_active?: boolean
          question_a_id: string
          question_b_id: string
        }
        Update: {
          category?: string | null
          created_at?: string
          difficulty?: string
          id?: string
          is_active?: boolean
          question_a_id?: string
          question_b_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_pairs_question_a_id_fkey"
            columns: ["question_a_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_pairs_question_b_id_fkey"
            columns: ["question_b_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      question_submissions: {
        Row: {
          admin_note: string | null
          category: string
          created_at: string
          id: string
          reason: string | null
          show_author: boolean
          status: string
          text_ar: string | null
          text_de: string | null
          text_en: string | null
          user_id: string
        }
        Insert: {
          admin_note?: string | null
          category: string
          created_at?: string
          id?: string
          reason?: string | null
          show_author?: boolean
          status?: string
          text_ar?: string | null
          text_de?: string | null
          text_en?: string | null
          user_id: string
        }
        Update: {
          admin_note?: string | null
          category?: string
          created_at?: string
          id?: string
          reason?: string | null
          show_author?: boolean
          status?: string
          text_ar?: string | null
          text_de?: string | null
          text_en?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      questions: {
        Row: {
          ai_generated: boolean
          category: string
          created_at: string
          daily_date: string | null
          daily_slot: number | null
          display_number: number
          id: string
          is_active: boolean
          is_daily: boolean
          is_reviewed: boolean
          play_count: number
          question_type: Database["public"]["Enums"]["question_type"]
          show_author: boolean
          source: string | null
          sub_level: number | null
          submitted_by_user_id: string | null
          text_ar: string
          text_de: string
          text_en: string | null
          tier: Database["public"]["Enums"]["question_tier"]
          updated_at: string
        }
        Insert: {
          ai_generated?: boolean
          category?: string
          created_at?: string
          daily_date?: string | null
          daily_slot?: number | null
          display_number?: number
          id?: string
          is_active?: boolean
          is_daily?: boolean
          is_reviewed?: boolean
          play_count?: number
          question_type?: Database["public"]["Enums"]["question_type"]
          show_author?: boolean
          source?: string | null
          sub_level?: number | null
          submitted_by_user_id?: string | null
          text_ar: string
          text_de: string
          text_en?: string | null
          tier?: Database["public"]["Enums"]["question_tier"]
          updated_at?: string
        }
        Update: {
          ai_generated?: boolean
          category?: string
          created_at?: string
          daily_date?: string | null
          daily_slot?: number | null
          display_number?: number
          id?: string
          is_active?: boolean
          is_daily?: boolean
          is_reviewed?: boolean
          play_count?: number
          question_type?: Database["public"]["Enums"]["question_type"]
          show_author?: boolean
          source?: string | null
          sub_level?: number | null
          submitted_by_user_id?: string | null
          text_ar?: string
          text_de?: string
          text_en?: string | null
          tier?: Database["public"]["Enums"]["question_tier"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "questions_submitted_by_user_id_fkey"
            columns: ["submitted_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      reactions: {
        Row: {
          answer_id: string
          created_at: string
          emoji: string
          id: string
          user_id: string
        }
        Insert: {
          answer_id: string
          created_at?: string
          emoji: string
          id?: string
          user_id: string
        }
        Update: {
          answer_id?: string
          created_at?: string
          emoji?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reactions_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          answer_id: string
          created_at: string
          id: string
          note: string | null
          reason: Database["public"]["Enums"]["report_reason"]
          reporter_id: string | null
          status: string
        }
        Insert: {
          answer_id: string
          created_at?: string
          id?: string
          note?: string | null
          reason: Database["public"]["Enums"]["report_reason"]
          reporter_id?: string | null
          status?: string
        }
        Update: {
          answer_id?: string
          created_at?: string
          id?: string
          note?: string | null
          reason?: Database["public"]["Enums"]["report_reason"]
          reporter_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      request_counts: {
        Row: {
          action: string
          count: number
          user_id: string
          window_start: string
        }
        Insert: {
          action: string
          count?: number
          user_id: string
          window_start?: string
        }
        Update: {
          action?: string
          count?: number
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
      room_host_tokens: {
        Row: {
          created_at: string
          room_id: string
          token: string
        }
        Insert: {
          created_at?: string
          room_id: string
          token: string
        }
        Update: {
          created_at?: string
          room_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_host_tokens_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_participants: {
        Row: {
          guest_name: string | null
          id: string
          is_ready: boolean
          joined_at: string
          room_id: string
          score: number
          user_id: string | null
        }
        Insert: {
          guest_name?: string | null
          id?: string
          is_ready?: boolean
          joined_at?: string
          room_id: string
          score?: number
          user_id?: string | null
        }
        Update: {
          guest_name?: string | null
          id?: string
          is_ready?: boolean
          joined_at?: string
          room_id?: string
          score?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "room_participants_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      rooms: {
        Row: {
          category: string | null
          code: string
          created_at: string
          creator_handle: string | null
          expires_at: string
          host_guest_name: string | null
          host_id: string | null
          id: string
          is_active: boolean
          is_live_event: boolean
          max_players: number
          mode: Database["public"]["Enums"]["game_mode"]
          phase: string
          question_id: string | null
          question_skipped_round: number | null
          round_advanced_at: string | null
          round_number: number
          tier: Database["public"]["Enums"]["question_tier"]
          total_rounds: number
          used_question_ids: string[]
          voting_seconds: number | null
        }
        Insert: {
          category?: string | null
          code: string
          created_at?: string
          creator_handle?: string | null
          expires_at?: string
          host_guest_name?: string | null
          host_id?: string | null
          id?: string
          is_active?: boolean
          is_live_event?: boolean
          max_players?: number
          mode?: Database["public"]["Enums"]["game_mode"]
          phase?: string
          question_id?: string | null
          question_skipped_round?: number | null
          round_advanced_at?: string | null
          round_number?: number
          tier?: Database["public"]["Enums"]["question_tier"]
          total_rounds?: number
          used_question_ids?: string[]
          voting_seconds?: number | null
        }
        Update: {
          category?: string | null
          code?: string
          created_at?: string
          creator_handle?: string | null
          expires_at?: string
          host_guest_name?: string | null
          host_id?: string | null
          id?: string
          is_active?: boolean
          is_live_event?: boolean
          max_players?: number
          mode?: Database["public"]["Enums"]["game_mode"]
          phase?: string
          question_id?: string | null
          question_skipped_round?: number | null
          round_advanced_at?: string | null
          round_number?: number
          tier?: Database["public"]["Enums"]["question_tier"]
          total_rounds?: number
          used_question_ids?: string[]
          voting_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "rooms_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      time_capsule_entries: {
        Row: {
          answer_text: string
          created_at: string
          id: string
          new_answer_at: string | null
          new_answer_text: string | null
          question_id: string
          revealed_at: string | null
          sealed_until: string
          user_id: string
        }
        Insert: {
          answer_text: string
          created_at?: string
          id?: string
          new_answer_at?: string | null
          new_answer_text?: string | null
          question_id: string
          revealed_at?: string | null
          sealed_until?: string
          user_id: string
        }
        Update: {
          answer_text?: string
          created_at?: string
          id?: string
          new_answer_at?: string | null
          new_answer_text?: string | null
          question_id?: string
          revealed_at?: string | null
          sealed_until?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_capsule_entries_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "time_capsule_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_capsule_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      time_capsule_questions: {
        Row: {
          category: string
          created_at: string
          id: string
          is_active: boolean
          text_ar: string
          text_de: string
          text_en: string | null
        }
        Insert: {
          category?: string
          created_at?: string
          id?: string
          is_active?: boolean
          text_ar: string
          text_de: string
          text_en?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          is_active?: boolean
          text_ar?: string
          text_de?: string
          text_en?: string | null
        }
        Relationships: []
      }
      user_achievements: {
        Row: {
          achievement_id: string
          earned_at: string
          user_id: string
        }
        Insert: {
          achievement_id: string
          earned_at?: string
          user_id: string
        }
        Update: {
          achievement_id?: string
          earned_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_achievements_achievement_id_fkey"
            columns: ["achievement_id"]
            isOneToOne: false
            referencedRelation: "achievements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_achievements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      user_badges: {
        Row: {
          badge_type: string
          earned_at: string
          id: string
          user_id: string
        }
        Insert: {
          badge_type: string
          earned_at?: string
          id?: string
          user_id: string
        }
        Update: {
          badge_type?: string
          earned_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_badges_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          age_verified: boolean
          avatar_url: string | null
          bio: string | null
          created_at: string
          display_name: string
          expo_push_token: string | null
          id: string
          language: Database["public"]["Enums"]["language_code"]
          level: number
          notify_on_engagement: boolean
          streak_days: number
          streak_last: string | null
          subscription: Database["public"]["Enums"]["subscription_tier"]
          tier: Database["public"]["Enums"]["question_tier"]
          total_answers: number
          total_wins: number
          updated_at: string
          username: string
          win_streak: number
          xp: number
        }
        Insert: {
          age_verified?: boolean
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name: string
          expo_push_token?: string | null
          id: string
          language?: Database["public"]["Enums"]["language_code"]
          level?: number
          notify_on_engagement?: boolean
          streak_days?: number
          streak_last?: string | null
          subscription?: Database["public"]["Enums"]["subscription_tier"]
          tier?: Database["public"]["Enums"]["question_tier"]
          total_answers?: number
          total_wins?: number
          updated_at?: string
          username: string
          win_streak?: number
          xp?: number
        }
        Update: {
          age_verified?: boolean
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string
          expo_push_token?: string | null
          id?: string
          language?: Database["public"]["Enums"]["language_code"]
          level?: number
          notify_on_engagement?: boolean
          streak_days?: number
          streak_last?: string | null
          subscription?: Database["public"]["Enums"]["subscription_tier"]
          tier?: Database["public"]["Enums"]["question_tier"]
          total_answers?: number
          total_wins?: number
          updated_at?: string
          username?: string
          win_streak?: number
          xp?: number
        }
        Relationships: []
      }
      votes: {
        Row: {
          answer_id: string
          created_at: string
          id: string
          room_id: string | null
          round_number: number | null
          voter_id: string | null
        }
        Insert: {
          answer_id: string
          created_at?: string
          id?: string
          room_id?: string | null
          round_number?: number | null
          voter_id?: string | null
        }
        Update: {
          answer_id?: string
          created_at?: string
          id?: string
          room_id?: string | null
          round_number?: number | null
          voter_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "votes_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "votes_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_events: {
        Row: {
          amount: number
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _apply_xp_award: {
        Args: { p_user_id: string; p_xp: number }
        Returns: undefined
      }
      _judge_predictions_core: {
        Args: {
          p_caller: string
          p_require_target: boolean
          p_results: Json
          p_room_id: string
          p_round_number: number
        }
        Returns: {
          correct: boolean
          correct_count: number
          prediction_text: string
          predictor_id: string
          predictor_username: string
          target_answer_id: string
          target_user_id: string
          target_username: string
          target_xp_awarded: number
          xp_awarded: number
        }[]
      }
      _pick_daily_fallback_candidate: {
        Args: {
          p_exclude_hypothetical?: boolean
          p_excluded_type?: Database["public"]["Enums"]["question_type"]
          p_required_type?: Database["public"]["Enums"]["question_type"]
          p_today: string
        }
        Returns: string
      }
      admin_approve_submission: {
        Args: { p_show_author: boolean; submission_id: string }
        Returns: {
          category: string
          id: string
          is_active: boolean
          text_ar: string
          text_de: string
          text_en: string
          tier: Database["public"]["Enums"]["question_tier"]
        }[]
      }
      admin_confirm_daily_questions: { Args: never; Returns: string }
      admin_delete_own_answers: { Args: never; Returns: undefined }
      admin_delete_user_answers: {
        Args: { target_user_id: string }
        Returns: undefined
      }
      admin_mark_reviewed: {
        Args: { p_question_id: string }
        Returns: undefined
      }
      admin_reject_submission: {
        Args: { note: string; submission_id: string }
        Returns: undefined
      }
      admin_reset_daily_answers: {
        Args: { question_ids: string[] }
        Returns: undefined
      }
      admin_review_report: {
        Args: { action: string; report_id: string }
        Returns: undefined
      }
      admin_set_daily_slot: {
        Args: { p_slot: number; question_id: string }
        Returns: undefined
      }
      admin_update_question: {
        Args: {
          p_category: string
          p_question_type: Database["public"]["Enums"]["question_type"]
          p_text_ar: string
          p_text_de: string
          p_text_en: string
          p_tier: Database["public"]["Enums"]["question_tier"]
          question_id: string
        }
        Returns: undefined
      }
      award_xp_event: {
        Args: { event_type: string; p_answer_id?: string }
        Returns: undefined
      }
      check_and_increment_rate_limit: {
        Args: {
          p_action: string
          p_max: number
          p_user_id: string
          p_window_seconds: number
        }
        Returns: boolean
      }
      check_comment_text: { Args: { p_text: string }; Returns: boolean }
      claim_reaction_win: { Args: { p_answer_id: string }; Returns: boolean }
      close_guessing_round: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: {
          correct_count: number
          fooled_count: number
          user_id: string
          username: string
          xp_awarded: number
        }[]
      }
      close_impostor_round: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: {
          correct: boolean
          impostor_user_id: string
          is_impostor: boolean
          pair_id: string
          question_a_id: string
          question_b_id: string
          total_players: number
          user_id: string
          username: string
          voted_for_user_id: string
          votes_against_impostor: number
          xp_awarded: number
        }[]
      }
      couple_agreement_bonus: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: undefined
      }
      couple_love_answer: {
        Args: { p_question_id: string; p_room_id: string; p_user_id: string }
        Returns: {
          just_completed: boolean
          loved_user_ids: string[]
        }[]
      }
      delete_question: { Args: { question_id: string }; Returns: undefined }
      ensure_daily_questions: { Args: never; Returns: undefined }
      generate_room_code: { Args: never; Returns: string }
      get_active_journeys: {
        Args: never
        Returns: {
          color: string
          current_question_index: number
          description_ar: string
          description_de: string
          description_en: string
          icon: string
          id: string
          is_completed: boolean
          order_index: number
          title_ar: string
          title_de: string
          title_en: string
          total_questions: number
        }[]
      }
      get_admin_stats: {
        Args: never
        Returns: {
          active_rooms: number
          active_users_24h: number
          answers_today_daily: number
          answers_today_party: number
          new_users_24h: number
          new_users_7d: number
          players_in_rooms: number
          total_users: number
        }[]
      }
      get_answer_of_the_day: {
        Args: never
        Returns: {
          answer_id: string
          answer_text: string
          avatar_url: string
          question_show_author: boolean
          question_submitted_by_user_id: string
          question_submitter_username: string
          question_text_ar: string
          question_text_de: string
          question_text_en: string
          style: Database["public"]["Enums"]["answer_style"]
          user_id: string
          username: string
          vote_count: number
        }[]
      }
      get_answer_reactions: {
        Args: { p_answer_id: string }
        Returns: {
          count: number
          emoji: string
          reacted_by_me: boolean
        }[]
      }
      get_comments_for_answer: {
        Args: { p_answer_id: string }
        Returns: {
          avatar_url: string
          created_at: string
          guest_name: string
          id: string
          is_own: boolean
          text: string
          user_id: string
          username: string
        }[]
      }
      get_featured_comment_today: {
        Args: never
        Returns: {
          comment_text: string
          commenter_avatar_url: string
          commenter_username: string
          question_text_ar: string
          question_text_de: string
          question_text_en: string
        }[]
      }
      get_feed: {
        Args: { p_limit?: number; p_user_id: string }
        Returns: {
          avatar_url: string
          created_at: string
          id: string
          is_winner: boolean
          level: number
          question_text_ar: string
          question_text_de: string
          style: string
          text: string
          user_id: string
          username: string
          vote_count: number
        }[]
      }
      get_friends_leaderboard: {
        Args: { p_user_id: string }
        Returns: {
          avatar_url: string
          dominant_style: Database["public"]["Enums"]["answer_style"]
          dominant_style_count: number
          level: number
          total_xp: number
          user_id: string
          username: string
        }[]
      }
      get_global_leaderboard: {
        Args: { p_limit?: number }
        Returns: {
          avatar_url: string
          dominant_style: Database["public"]["Enums"]["answer_style"]
          dominant_style_count: number
          level: number
          rank: number
          total_xp: number
          user_id: string
          username: string
        }[]
      }
      get_journey_answers: {
        Args: { p_journey_id: string }
        Returns: {
          answer_text: string
          created_at: string
          question_index: number
        }[]
      }
      get_journey_questions: {
        Args: { p_journey_id: string }
        Returns: {
          id: string
          order_index: number
          question_ar: string
          question_de: string
          question_en: string
        }[]
      }
      get_my_global_rank: {
        Args: never
        Returns: {
          rank: number
          total_xp: number
        }[]
      }
      get_my_question: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: {
          question_id: string
          show_author: boolean
          submitted_by_user_id: string
          submitter_username: string
          text_ar: string
          text_de: string
          text_en: string
        }[]
      }
      get_my_time_capsule_entries: {
        Args: never
        Returns: {
          answer_text: string
          created_at: string
          id: string
          is_sealed: boolean
          new_answer_text: string
          question_id: string
          question_text_ar: string
          question_text_de: string
          question_text_en: string
          revealed_at: string
          sealed_until: string
        }[]
      }
      get_notifications: {
        Args: { p_limit?: number }
        Returns: {
          actor_avatar_url: string
          actor_user_id: string
          actor_username: string
          answer_id: string
          answer_preview: string
          comment_id: string
          comment_preview: string
          created_at: string
          id: string
          is_read: boolean
          type: string
        }[]
      }
      get_pending_reports: {
        Args: never
        Returns: {
          answer_id: string
          answer_text: string
          created_at: string
          id: string
          note: string
          question_text_ar: string
          question_text_de: string
          reason: Database["public"]["Enums"]["report_reason"]
          report_count: number
          reporter_username: string
        }[]
      }
      get_pending_submissions: {
        Args: never
        Returns: {
          avatar_url: string
          category: string
          created_at: string
          dominant_style: Database["public"]["Enums"]["answer_style"]
          dominant_style_count: number
          id: string
          level: number
          reason: string
          show_author: boolean
          text_ar: string
          text_de: string
          text_en: string
          user_id: string
          username: string
        }[]
      }
      get_random_question: {
        Args: {
          exclude_ids?: string[]
          p_category?: string
          p_sub_level?: number
        }
        Returns: {
          ai_generated: boolean
          category: string
          created_at: string
          daily_date: string | null
          daily_slot: number | null
          display_number: number
          id: string
          is_active: boolean
          is_daily: boolean
          is_reviewed: boolean
          play_count: number
          question_type: Database["public"]["Enums"]["question_type"]
          show_author: boolean
          source: string | null
          sub_level: number | null
          submitted_by_user_id: string | null
          text_ar: string
          text_de: string
          text_en: string | null
          tier: Database["public"]["Enums"]["question_tier"]
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "questions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_recent_push_registration_log: {
        Args: { p_limit?: number }
        Returns: {
          created_at: string
          error_text: string
          id: string
          outcome: string
          platform: string
          user_id: string
          username: string
        }[]
      }
      get_recent_signups: {
        Args: { p_limit?: number }
        Returns: {
          avatar_url: string
          created_at: string
          has_answered: boolean
          id: string
          level: number
          username: string
          xp: number
        }[]
      }
      get_room_mode_by_code: { Args: { p_code: string }; Returns: string }
      get_round_answers: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: {
          answer_id: string
          avatar_url: string
          text: string
          user_id: string
          username: string
        }[]
      }
      get_style_counts: {
        Args: { p_user_id: string }
        Returns: {
          count: number
          style: Database["public"]["Enums"]["answer_style"]
        }[]
      }
      get_time_capsule_question: {
        Args: never
        Returns: {
          id: string
          text_ar: string
          text_de: string
          text_en: string
        }[]
      }
      get_today_reaction_stats: {
        Args: never
        Returns: {
          brave_count: number
          empathy_count: number
          funny_count: number
          honest_count: number
          total_reactions: number
        }[]
      }
      get_unread_notification_count: { Args: never; Returns: number }
      get_user_badges: {
        Args: never
        Returns: {
          badge_type: string
          earned_at: string
          icon: string
          journey_id: string
          title_ar: string
          title_de: string
          title_en: string
        }[]
      }
      get_weekly_archive: {
        Args: { p_days?: number }
        Returns: {
          answer_count: number
          comment_count: number
          daily_date: string
          daily_slot: number
          my_answer_id: string
          my_answer_text: string
          question_id: string
          show_author: boolean
          submitted_by_user_id: string
          submitter_username: string
          text_ar: string
          text_de: string
          text_en: string
          top_answer_style: Database["public"]["Enums"]["answer_style"]
          top_answer_text: string
          top_answer_username: string
          top_answer_votes: number
        }[]
      }
      host_force_judge_predictions: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: {
          correct: boolean
          correct_count: number
          prediction_text: string
          predictor_id: string
          predictor_username: string
          target_answer_id: string
          target_user_id: string
          target_username: string
          target_xp_awarded: number
          xp_awarded: number
        }[]
      }
      is_admin: { Args: never; Returns: boolean }
      is_room_participant: { Args: { p_room_id: string }; Returns: boolean }
      judge_predictions: {
        Args: { p_results: Json; p_room_id: string; p_round_number: number }
        Returns: {
          correct: boolean
          correct_count: number
          prediction_text: string
          predictor_id: string
          predictor_username: string
          target_answer_id: string
          target_user_id: string
          target_username: string
          target_xp_awarded: number
          xp_awarded: number
        }[]
      }
      mark_notifications_read: { Args: never; Returns: undefined }
      post_comment: {
        Args: { p_answer_id: string; p_text: string }
        Returns: {
          created_at: string
          id: string
        }[]
      }
      record_answer_stats: { Args: never; Returns: undefined }
      record_answer_with_style: {
        Args: { p_style: string }
        Returns: undefined
      }
      report_answer: {
        Args: { p_answer_id: string; p_note?: string; p_reason: string }
        Returns: undefined
      }
      report_comment: {
        Args: { p_comment_id: string; p_note?: string; p_reason: string }
        Returns: undefined
      }
      reset_win_streak: { Args: never; Returns: undefined }
      reveal_time_capsule_entry: {
        Args: { p_entry_id: string }
        Returns: undefined
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      start_guessme_round: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: undefined
      }
      start_impostor_round: {
        Args: { p_room_id: string; p_round_number: number }
        Returns: undefined
      }
      submit_guesses: {
        Args: { p_guesses: Json; p_room_id: string; p_round_number: number }
        Returns: undefined
      }
      submit_impostor_vote: {
        Args: {
          p_room_id: string
          p_round_number: number
          p_suspected_user_id: string
        }
        Returns: undefined
      }
      submit_journey_answer: {
        Args: {
          p_answer_text: string
          p_journey_id: string
          p_question_index: number
        }
        Returns: {
          badge_awarded: boolean
          is_completed: boolean
          new_index: number
          xp_awarded: boolean
        }[]
      }
      submit_prediction: {
        Args: { p_room_id: string; p_round_number: number; p_text: string }
        Returns: undefined
      }
      submit_question: {
        Args: {
          p_category: string
          p_reason: string
          p_show_author: boolean
          p_text_ar: string
          p_text_de: string
          p_text_en: string
        }
        Returns: string
      }
      submit_time_capsule_entry: {
        Args: { p_answer_text: string; p_question_id: string }
        Returns: {
          id: string
          sealed_until: string
        }[]
      }
      submit_time_capsule_reflection: {
        Args: { p_entry_id: string; p_new_answer_text: string }
        Returns: undefined
      }
      toggle_reaction: {
        Args: { p_answer_id: string; p_emoji: string }
        Returns: boolean
      }
      update_daily_stats: { Args: { p_style: string }; Returns: undefined }
      update_profile: {
        Args: { p_avatar_url?: string; p_bio?: string; p_username?: string }
        Returns: undefined
      }
    }
    Enums: {
      answer_style: "funny" | "honest" | "brave" | "empathy"
      game_mode:
        | "solo"
        | "party"
        | "duel"
        | "live_event"
        | "couple"
        | "whosaidit"
        | "impostor"
        | "guessme"
      language_code: "de" | "ar" | "en"
      question_tier: "junior" | "standard" | "adult"
      question_type:
        | "hypothetical"
        | "confession"
        | "memory"
        | "dilemma"
        | "hot_take"
        | "prediction"
        | "persuade"
        | "superlative"
        | "judgment"
        | "perspective"
      report_reason:
        | "spam"
        | "offensive"
        | "inappropriate"
        | "harassment"
        | "other"
      subscription_tier: "free" | "premium"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      answer_style: ["funny", "honest", "brave", "empathy"],
      game_mode: [
        "solo",
        "party",
        "duel",
        "live_event",
        "couple",
        "whosaidit",
        "impostor",
        "guessme",
      ],
      language_code: ["de", "ar", "en"],
      question_tier: ["junior", "standard", "adult"],
      question_type: [
        "hypothetical",
        "confession",
        "memory",
        "dilemma",
        "hot_take",
        "prediction",
        "persuade",
        "superlative",
        "judgment",
        "perspective",
      ],
      report_reason: [
        "spam",
        "offensive",
        "inappropriate",
        "harassment",
        "other",
      ],
      subscription_tier: ["free", "premium"],
    },
  },
} as const
