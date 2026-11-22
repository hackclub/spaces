import express from "express";
import {
  createContainer,
  startContainer,
  stopContainer,
  getContainerStatus,
  getUserSpaces,
  deleteSpace,
  availableSpaceTypes,
  spaceConfigs,
  spaceOpenLink
} from "../../utils/spaces.js";
import { getUser } from "../../utils/user.js";
import { readyTemplateTypes, templateVersions } from "../../utils/templates.js";
import pg from "../../utils/db.js";
import { containerOpsLimiter } from "../../middlewares/rate-limit.middleware.js";
import { extractAuth } from "../../middlewares/auth.middleware.js";
import { BadRequest, Conflict, NotFound, Unauthorized } from "../../lib/errors.js";

const router = express.Router();

router.use(extractAuth);

const signedInUser = async (req) => {
  const user = await getUser(req.authToken);
  if (!user) throw new Unauthorized("Unauthorized");
  return user;
};

router.post("/create", containerOpsLimiter, async (req, res) => {
  const { type, name, homeDir, repo } = req.body;
  res.json(await createContainer(type, req.authToken, name ?? homeDir, repo));
});

router.post("/start/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await startContainer(req.params.spaceId, req.authToken));
});

router.post("/stop/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await stopContainer(req.params.spaceId, req.authToken));
});

router.get("/status/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await getContainerStatus(req.params.spaceId, req.authToken));
});

router.get("/types", async (req, res) => {
  const user = await signedInUser(req);
  const [readyTypes, versions] = await Promise.all([
    readyTemplateTypes(spaceConfigs).catch(() => new Set()),
    templateVersions(spaceConfigs).catch(() => new Map())
  ]);
  res.json({ types: availableSpaceTypes(user, readyTypes, versions) });
});

router.get("/list", async (req, res) => {
  const spaces = await getUserSpaces(req.authToken);
  res.json({
    message: "Spaces retrieved successfully",
    spaces
  });
});

router.delete("/delete/:spaceId", containerOpsLimiter, async (req, res) => {
  res.json(await deleteSpace(req.params.spaceId, req.authToken));
});

router.post("/:spaceId/favorite", async (req, res) => {
  const { spaceId } = req.params;
  const user = await signedInUser(req);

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
  const user = await signedInUser(req);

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
  const user = await signedInUser(req);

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
