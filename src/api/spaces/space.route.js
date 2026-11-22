import express from "express";
import { createContainer, startContainer, stopContainer, deleteSpace } from "../../modules/spaces/lifecycle.service.js";
import { getContainerStatus, getUserSpaces, spaceOpenLink } from "../../modules/spaces/spaces.service.js";
import { availableSpaceTypes, spaceConfigs } from "../../modules/spaces/catalog.js";
import { readyTemplateTypes, templateVersions } from "../../utils/templates.js";
import pg from "../../utils/db.js";
import { containerOpsLimiter } from "../../middlewares/rate-limit.middleware.js";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { BadRequest, Conflict, NotFound } from "../../lib/errors.js";

const router = express.Router();

router.use(requireAuth);

router.post("/create", containerOpsLimiter, async (req, res) => {
  const { type, name, homeDir, repo } = req.body;
  res.json(await createContainer(req.user, type, name ?? homeDir, repo));
});

router.post("/start/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await startContainer(req.user, req.params.spaceId));
});

router.post("/stop/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await stopContainer(req.user, req.params.spaceId));
});

router.get("/status/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await getContainerStatus(req.user, req.params.spaceId));
});

router.get("/types", async (req, res) => {
  const { user } = req;
  const [readyTypes, versions] = await Promise.all([
    readyTemplateTypes(spaceConfigs).catch(() => new Set()),
    templateVersions(spaceConfigs).catch(() => new Map())
  ]);
  res.json({ types: availableSpaceTypes(user, readyTypes, versions) });
});

router.get("/list", async (req, res) => {
  const spaces = await getUserSpaces(req.user);
  res.json({
    message: "Spaces retrieved successfully",
    spaces
  });
});

router.delete("/delete/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await deleteSpace(req.user, req.params.spaceId));
});

router.post("/:spaceId/favorite", async (req, res) => {
  const { spaceId } = req.params;
  const { user } = req;

  const space = await pg('spaces')
    .where({ id: spaceId, user_id: user.id })
    .first();
  if (!space) throw new NotFound("Space not found");

  const [updated] = await pg('spaces')
    .where({ id: spaceId })
    .update({ is_favorite: !space.is_favorite })
    .returning(['id', 'is_favorite']);

  res.json({ success: true, is_favorite: updated.is_favorite });
});

router.post("/:spaceId/open", containerOpsLimiter, async (req, res) => {
  const { user } = req;

  const result = await spaceOpenLink(req.params.spaceId, user);
  if (result.needsRestart) {
    throw new Conflict("This space needs a restart before it can open with the new sign-in. Stop it, then start it again.", {
      code: "needs_restart",
      data: { reason: "needs_restart" }
    });
  }
  res.json({ url: result.url });
});

router.post("/:spaceId/rename", async (req, res) => {
  const { spaceId } = req.params;
  const { user } = req;

  const name = typeof req.body.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 64) {
    throw new BadRequest("Give your space a name of up to 64 characters.");
  }

  const [updated] = await pg('spaces')
    .where({ id: spaceId, user_id: user.id })
    .update({ name })
    .returning(['id', 'name']);
  if (!updated) throw new NotFound("Space not found");

  res.json({ success: true, name: updated.name });
});

export default router;
