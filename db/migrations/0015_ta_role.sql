-- The TA role (D41, docs/ARCHITECTURE.md §8.16): runs the class like a leader but never reads entries sent to
-- leaders and not shared. Adding an enum value changes no rows.
ALTER TYPE "public"."role" ADD VALUE 'TA' BEFORE 'COURSE_LEADER';
