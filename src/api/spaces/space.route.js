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

const router = express.Router();

router.use(extractAuth);

const sendError = (res, err) => {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message, ...(err.reason ? { reason: err.reason } : {}) });
  }
  if (/required|Missing|Invalid authorization/.test(err.message)) {
    return res.status(400).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
};

router.post("/create", containerOpsLimiter, async (req, res) => {
  const { type, name, homeDir, repo } = req.body;
  const authorization = req.authToken;
  
  try {
    const result = await createContainer(type, authorization, name ?? homeDir, repo);
    res.json(result);
  } catch (err) {
    if (err.validTypes) {
      return res.status(400).json({ 
        error: err.message, 
        validTypes: err.validTypes
      });
    }
    
    sendError(res, err);
  }
});

router.post("/start/:spaceId", containerOpsLimiter, async (req, res) => {
  const { spaceId } = req.params;
  const authorization = req.authToken;
  
  try {
    const result = await startContainer(spaceId, authorization);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});


router.post("/stop/:spaceId", containerOpsLimiter, async (req, res) => {
  const { spaceId } = req.params;
  const authorization = req.authToken;
  
  try {
    const result = await stopContainer(spaceId, authorization);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

router.get("/status/:spaceId", containerOpsLimiter, async (req, res) => {
  const { spaceId } = req.params;
  const authorization = req.authToken;
  
  try {
    const result = await getContainerStatus(spaceId, authorization);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

router.get("/types", async (req, res) => {
  try {
    const user = await getUser(req.authToken);
    if (!user) return res.status(401).json({ error: "Unauthorized" });
    const [readyTypes, versions] = await Promise.all([
      readyTemplateTypes(spaceConfigs).catch(() => new Set()),
      templateVersions(spaceConfigs).catch(() => new Map())
    ]);
    res.json({ types: availableSpaceTypes(user, readyTypes, versions) });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/v1/spaces/list - List all spaces for authenticated user
router.get("/list", async (req, res) => {
  const authorization = req.authToken;
  
  try {
    const spaces = await getUserSpaces(authorization);
    res.json({
      message: "Spaces retrieved successfully",
      spaces
    });
  } catch (err) {
    sendError(res, err);
  }
});

router.delete("/delete/:spaceId", containerOpsLimiter, async (req, res) => {
  const { spaceId } = req.params;
  const authorization = req.authToken;
  
  try {
    const result = await deleteSpace(spaceId, authorization);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});
router.post("/:spaceId/favorite", async (req, res) => {
  const { spaceId } = req.params;
  const authorization = req.authToken;
  try {
    const user = await getUser(authorization);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const space = await pg('spaces')
      .where({ id: spaceId, user_id: user.id })
      .first();
    if (!space) return res.status(404).json({ error: "Space not found" });

    const [updated] = await pg('spaces')
      .where({ id: spaceId })
      .update({ is_favorite: !space.is_favorite })
      .returning(['id', 'is_favorite']);

    res.json({ success: true, is_favorite: updated.is_favorite });
  } catch (err) {
    sendError(res, err);
  }
});

router.post("/:spaceId/open", containerOpsLimiter, async (req, res) => {
  try {
    const user = await getUser(req.authToken);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const result = await spaceOpenLink(req.params.spaceId, user);
    if (result.needsRestart) {
      return res.status(409).json({
        error: "This space needs a restart before it can open with the new sign-in. Stop it, then start it again.",
        reason: "needs_restart"
      });
    }
    res.json({ url: result.url });
  } catch (err) {
    sendError(res, err);
  }
});

router.post("/:spaceId/rename", async (req, res) => {
  const { spaceId } = req.params;
  const authorization = req.authToken;
  try {
    const user = await getUser(authorization);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    const name = typeof req.body.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 64) {
      return res.status(400).json({ error: "Give your space a name of up to 64 characters." });
    }

    const [updated] = await pg('spaces')
      .where({ id: spaceId, user_id: user.id })
      .update({ name })
      .returning(['id', 'name']);
    if (!updated) return res.status(404).json({ error: "Space not found" });

    res.json({ success: true, name: updated.name });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
