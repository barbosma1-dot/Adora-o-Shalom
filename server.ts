import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route to Sync with Supabase (Generic)
  app.post("/api/sync-supabase", async (req, res) => {
    const { slots, missions, users, series } = req.body;

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: "Supabase credentials not configured in settings." });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    try {
      // Sync Slots
      if (slots && slots.length > 0) {
        const slotsData = slots.map((slot: any) => ({
          id: slot.id,
          mission_id: slot.missionId,
          series_id: slot.seriesId || null,
          name: slot.name || "Adoração",
          start_time: new Date(slot.startTime.seconds * 1000).toISOString(),
          end_time: slot.endTime ? new Date(slot.endTime.seconds * 1000).toISOString() : null,
          participants: slot.participants || [],
          participant_ids: slot.participantIds || [],
          is_mass: !!slot.isMass,
          is_cancelled: !!slot.isCancelled,
          type: slot.type || 'single',
          created_at: slot.createdAt ? new Date(slot.createdAt.seconds * 1000).toISOString() : new Date().toISOString()
        }));
        const { error } = await supabase.from('adoration_slots').upsert(slotsData);
        if (error) throw error;
      }

      // Sync Missions
      if (missions && missions.length > 0) {
        const missionsData = missions.map((m: any) => ({
          id: m.id,
          name: m.name,
          description: m.description || "",
          responsible_ids: m.responsibleIds || []
        }));
        const { error } = await supabase.from('missions').upsert(missionsData);
        if (error) throw error;
      }

      // Sync Users
      if (users && users.length > 0) {
        const usersData = users.map((u: any) => ({
          uid: u.uid,
          display_name: u.displayName || "",
          full_name: u.fullName || "",
          email: u.email,
          role: u.role || "user",
          status: u.status || "pending",
          mission_id: u.missionId || null,
          phone: u.phone || "",
          engagement: u.engagement || "",
          formative_level: u.formativeLevel || "",
          photo_url: u.photoURL || ""
        }));
        const { error } = await supabase.from('users').upsert(usersData);
        if (error) throw error;
      }

      // Sync Series
      if (series && series.length > 0) {
        const seriesData = series.map((s: any) => ({
          id: s.id,
          mission_id: s.missionId,
          name: s.name,
          type: s.type,
          start_time: s.startTime,
          end_time: s.endTime,
          active: !!s.active,
          selected_days: s.selectedDays || [],
          weekly_participants: s.weeklyParticipants || [],
          created_at: s.createdAt ? new Date(s.createdAt.seconds * 1000).toISOString() : new Date().toISOString()
        }));
        const { error } = await supabase.from('adoration_series').upsert(seriesData);
        if (error) throw error;
      }

      // Sync Notifications
      if (req.body.notifications && req.body.notifications.length > 0) {
        const notificationsData = req.body.notifications.map((n: any) => ({
          id: n.id,
          user_id: n.userId || n.uid,
          title: n.title,
          body: n.body,
          type: n.type,
          is_read: !!n.read,
          link: n.link || "",
          created_at: n.createdAt ? new Date(n.createdAt.seconds * 1000).toISOString() : new Date().toISOString()
        }));
        const { error } = await supabase.from('notifications').upsert(notificationsData);
        if (error) throw error;
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error("Supabase Sync Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // API Route for summary reports
  app.get("/api/reports/summary", async (req, res) => {
    const authHeader = req.headers["authorization"];
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: "Supabase credentials not configured in settings." });
    }

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Unauthorized: Missing Authorization header" });
    }

    const token = authHeader.substring(7).trim();
    if (token !== supabaseKey) {
      return res.status(401).json({ error: "Unauthorized: Invalid service role key" });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    try {
      // Fetch all missions
      const { data: missions, error: missionsError } = await supabase
        .from("missions")
        .select("*");

      if (missionsError) throw missionsError;

      // Fetch all users
      const { data: users, error: usersError } = await supabase
        .from("users")
        .select("*");

      if (usersError) throw usersError;

      // Fetch all slots
      const { data: slots, error: slotsError } = await supabase
        .from("adoration_slots")
        .select("*");

      if (slotsError) throw slotsError;

      const report = (missions || []).map((mission: any) => {
        const missionId = mission.id;
        const missionName = mission.name;

        // Filter users in this mission
        const missionUsers = (users || []).filter((u: any) => u.mission_id === missionId);

        // 1. total de participantes por nível de engagement (Amigo/Obra/Cal/CV)
        const engagementCounts: Record<string, number> = {
          "Amigo": 0,
          "Obra": 0,
          "Cal": 0,
          "CV": 0,
          "Outros": 0
        };

        for (const u of missionUsers) {
          const eng = u.engagement;
          if (eng === "Amigo") engagementCounts["Amigo"]++;
          else if (eng === "Obra") engagementCounts["Obra"]++;
          else if (eng === "Cal") engagementCounts["Cal"]++;
          else if (eng === "CV") engagementCounts["CV"]++;
          else engagementCounts["Outros"]++;
        }

        // Filter slots for this mission
        const missionSlots = (slots || []).filter((s: any) => s.mission_id === missionId);

        // 2. total de horários de adoração (ScheduleSlot) preenchidos vs. vagos, por missão
        let preenchidos = 0;
        let vagos = 0;
        let cancelados = 0;

        for (const s of missionSlots) {
          if (s.is_cancelled) {
            cancelados++;
          } else {
            const participantCount = s.participants
              ? (Array.isArray(s.participants)
                ? s.participants.length
                : 0)
              : 0;

            if (participantCount > 0) {
              preenchidos++;
            } else {
              vagos++;
            }
          }
        }

        // 3. total de participantes com isWeekly = true por missão (frequência semanal)
        const weeklyUids = new Set<string>();
        let totalWeeklyAssignments = 0;

        for (const s of missionSlots) {
          if (s.is_cancelled) continue;
          if (s.participants && Array.isArray(s.participants)) {
            for (const p of s.participants) {
              if (p && p.isWeekly === true) {
                weeklyUids.add(p.uid);
                totalWeeklyAssignments++;
              }
            }
          }
        }

        return {
          mission_id: missionId,
          mission_name: missionName,
          engagement_summary: engagementCounts,
          slots_summary: {
            total: missionSlots.length,
            preenchidos,
            vagos,
            cancelados
          },
          weekly_frequency_summary: {
            unique_weekly_participants: weeklyUids.size,
            total_weekly_assignments: totalWeeklyAssignments,
            participant_uids: Array.from(weeklyUids)
          }
        };
      });

      res.json({
        report_timestamp: new Date().toISOString(),
        summary: report
      });
    } catch (error: any) {
      console.error("Summary Report Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
