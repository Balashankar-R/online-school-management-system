import express from "express";
import bcrypt from "bcrypt";
import crypto from "crypto";
import { body, validationResult } from "express-validator";
import { getDb } from "../utils/mongo.js";
import { ensureDefaultUsers } from "../utils/ensureDefaultUsers.js";
import { signJwt } from "../middleware/auth.js";

export const authRouter = express.Router();

const generateProfileHash = (student) => {
  const data = `${student.id}-${student.first_name}-${student.last_name}-H@shS@lt2026`;
  return crypto.createHash("sha256").update(data).digest("hex");
};

authRouter.post(
  "/login",
  body("email").isEmail(),
  body("password").isLength({ min: 6 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const emailNorm = String(req.body.email || "")
      .trim()
      .toLowerCase();
    const { password } = req.body;
    try {
      await ensureDefaultUsers();
      const db = await getDb();
      const user = await db.collection("Users").findOne(
        {
          $expr: {
            $eq: [{ $toLower: { $ifNull: ["$email", ""] } }, emailNorm],
          },
        },
        { projection: { _id: 1, id: 1, email: 1, password_hash: 1, role: 1 } }
      );

      if (!user) {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      const hash = user.password_hash;
      if (!hash || typeof hash !== "string") {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      let match = false;
      try {
        match = await bcrypt.compare(password, hash);
      } catch {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      if (!match) {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      const uid = user.id ?? user._id;
      const token = signJwt({ id: uid, email: user.email, role: user.role });
      return res.json({ token, role: user.role });
    } catch (e) {
      const msg = e.message || String(e);
      const unavailable =
        msg.includes("MongoServerSelectionError") ||
        msg.includes("Server selection timed out") ||
        msg.includes("ECONNREFUSED") ||
        msg.includes("SSL") ||
        msg.includes("querySrv") ||
        msg.includes("ENOTFOUND");
      const status = unavailable ? 503 : 500;
      return res.status(status).json({
        message: unavailable ? "Database unavailable — check MongoDB Atlas (IP access, URI, cluster running)." : "Login failed",
        error: msg,
      });
    }
  }
);

authRouter.get("/profile-hash/:hash", async (req, res) => {
  try {
    const db = await getDb();
    const students = await db.collection("Students").find({}).toArray();
    const match = students.find((s) => generateProfileHash(s) === req.params.hash);
    if (!match) return res.status(404).json({ message: "No student found for this hash" });

    const grades = await db.collection("Grades").find({ student_id: match.id ?? match._id }).toArray();
    const attendance = await db
      .collection("Attendance")
      .find({ student_id: match.id ?? match._id })
      .toArray();

    const attRate = attendance.length
      ? Math.round((attendance.filter((a) => a.status === "Present").length / attendance.length) * 100)
      : 0;
    const avgGrade = grades.length
      ? Math.round((grades.reduce((sum, g) => sum + Number(g.marks_obtained || 0), 0) / grades.length) * 10) / 10
      : 0;

    res.json({
      student: match,
      stats: {
        attendanceRate: attRate,
        avgGrade: avgGrade,
        totalTests: grades.length,
      },
      recentGrades: grades.slice(0, 5),
    });
  } catch (e) {
    res.status(500).json({ message: "Verification failed", error: e.message });
  }
});

