-- Allow 'frame' evidence kind for extracted video keyframes.
ALTER TABLE "capture_evidence"
    DROP CONSTRAINT "capture_evidence_kind_check",
    ADD CONSTRAINT "capture_evidence_kind_check"
        CHECK ("kind" IN ('user_text', 'page_meta', 'caption', 'jsonld', 'page_text', 'audio', 'image', 'video', 'frame', 'transcript'));
