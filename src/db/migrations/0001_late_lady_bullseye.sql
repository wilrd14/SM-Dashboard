CREATE TYPE "public"."platform" AS ENUM('instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'youtube', 'mock');--> statement-breakpoint
CREATE TYPE "public"."social_account_status" AS ENUM('active', 'needs_reauth', 'error');--> statement-breakpoint
CREATE TYPE "public"."media_type" AS ENUM('text', 'image', 'video', 'carousel');--> statement-breakpoint
CREATE TYPE "public"."sync_run_status" AS ENUM('running', 'success', 'error');--> statement-breakpoint
CREATE TYPE "public"."sync_trigger" AS ENUM('cron', 'manual', 'connect');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('account_needs_reauth', 'sync_failed');--> statement-breakpoint
CREATE TABLE "account_metric_daily" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"social_account_id" uuid NOT NULL,
	"date" date NOT NULL,
	"followers" bigint,
	"impressions" bigint,
	"reach" bigint,
	"engagements" bigint,
	"profile_views" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_metric_daily_account_date_unique" UNIQUE("social_account_id","date")
);
--> statement-breakpoint
CREATE TABLE "social_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"platform" "platform" NOT NULL,
	"external_id" text NOT NULL,
	"handle" text NOT NULL,
	"display_name" text NOT NULL,
	"avatar_url" text,
	"profile_url" text NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text,
	"token_expires_at" timestamp with time zone,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "social_account_status" DEFAULT 'active' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_manual_sync_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_account_user_platform_external_unique" UNIQUE("user_id","platform","external_id")
);
--> statement-breakpoint
CREATE TABLE "external_post" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"social_account_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"caption" text,
	"permalink" text NOT NULL,
	"media_type" "media_type" NOT NULL,
	"thumbnail_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_post_account_external_unique" UNIQUE("social_account_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "post_metric_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_post_id" uuid NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"impressions" bigint,
	"reach" bigint,
	"likes" bigint,
	"comments" bigint,
	"shares" bigint,
	"saves" bigint,
	"views" bigint,
	"engagements" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"social_account_id" uuid NOT NULL,
	"trigger" "sync_trigger" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" "sync_run_status" DEFAULT 'running' NOT NULL,
	"error_code" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"type" "notification_type" NOT NULL,
	"message" text NOT NULL,
	"link" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_metric_daily" ADD CONSTRAINT "account_metric_daily_social_account_id_social_account_id_fk" FOREIGN KEY ("social_account_id") REFERENCES "public"."social_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_account" ADD CONSTRAINT "social_account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_post" ADD CONSTRAINT "external_post_social_account_id_social_account_id_fk" FOREIGN KEY ("social_account_id") REFERENCES "public"."social_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_metric_snapshot" ADD CONSTRAINT "post_metric_snapshot_external_post_id_external_post_id_fk" FOREIGN KEY ("external_post_id") REFERENCES "public"."external_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_run" ADD CONSTRAINT "sync_run_social_account_id_social_account_id_fk" FOREIGN KEY ("social_account_id") REFERENCES "public"."social_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_account_status_last_synced_at_idx" ON "social_account" USING btree ("status","last_synced_at");--> statement-breakpoint
CREATE INDEX "external_post_account_published_at_idx" ON "external_post" USING btree ("social_account_id","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "post_metric_snapshot_post_captured_at_idx" ON "post_metric_snapshot" USING btree ("external_post_id","captured_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sync_run_account_started_at_idx" ON "sync_run" USING btree ("social_account_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notification_user_read_created_idx" ON "notification" USING btree ("user_id","read_at","created_at" DESC NULLS LAST);