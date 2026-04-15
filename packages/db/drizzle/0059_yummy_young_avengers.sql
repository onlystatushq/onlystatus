CREATE TABLE `cert_notification_sent` (
	`id` integer PRIMARY KEY NOT NULL,
	`monitor_id` integer NOT NULL,
	`threshold_days` integer NOT NULL,
	`cert_fingerprint` text NOT NULL,
	`sent_at` integer NOT NULL,
	FOREIGN KEY (`monitor_id`) REFERENCES `monitor`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cert_notif_unique_idx` ON `cert_notification_sent` (`monitor_id`,`threshold_days`,`cert_fingerprint`);--> statement-breakpoint
ALTER TABLE `workspace` ADD `settings` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `page` ADD `logo` text(512) DEFAULT '';--> statement-breakpoint
ALTER TABLE `monitor` ADD `ignore_tls` integer DEFAULT false;