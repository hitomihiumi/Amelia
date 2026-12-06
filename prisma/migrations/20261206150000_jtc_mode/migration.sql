-- Join To Create: what happens when a channel owner joins the lobby again.
-- "return" moves them back to their channel (the old behaviour), "new" gives them a new channel.
ALTER TABLE "Guild" ADD COLUMN "jtcMode" TEXT NOT NULL DEFAULT 'return';
