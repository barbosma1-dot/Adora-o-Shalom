import { createClient } from "@supabase/supabase-js";

export async function onRequest(context: { request: Request; env: any }) {
  const { request, env } = context;

  // 1. Enable CORS preflight requests
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  // 2. Auth protection
  const authHeader = request.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return new Response(
      JSON.stringify({ error: "Unauthorized: Missing Authorization header" }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }

  const token = authHeader.substring(7).trim();
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY || "").trim();

  if (!serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Internal Server Error: Service role key not configured in environment" }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }

  if (token !== serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Unauthorized: Invalid service role key" }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }

  // 3. Connect to Supabase
  const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  if (!supabaseUrl) {
    return new Response(
      JSON.stringify({ error: "Internal Server Error: Supabase URL not configured" }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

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

    return new Response(
      JSON.stringify({
        report_timestamp: new Date().toISOString(),
        summary: report
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: "Failed to generate report", message: err.message }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
}
