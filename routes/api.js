import { Router } from "express";
import { apiRegister } from "../controllers/apiAuthController.js";
import { requireApiUser } from "../middleware/apiAuth.js";

const router = Router();

router.post("/create-account", apiRegister);
router.get("/user", requireApiUser, (req, res) => res.json(req.user));

export default router;
