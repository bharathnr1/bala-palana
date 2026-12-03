CREATE INDEX "assessment_class_idx" ON "assessment" USING btree ("academic_year","grade_id","term_id","subject_id");--> statement-breakpoint
CREATE INDEX "education_history_child_idx" ON "education_history" USING btree ("child_id");--> statement-breakpoint
CREATE INDEX "enrolment_year_grade_idx" ON "enrolment" USING btree ("academic_year","grade_id");--> statement-breakpoint
CREATE INDEX "document_child_created_idx" ON "document" USING btree ("child_id","created_at");--> statement-breakpoint
CREATE INDEX "team_cycle_idx" ON "team" USING btree ("cycle_id");--> statement-breakpoint
CREATE INDEX "team_member_child_idx" ON "team_member" USING btree ("child_id");--> statement-breakpoint
CREATE INDEX "child_guardian_guardian_idx" ON "child_guardian" USING btree ("guardian_id");