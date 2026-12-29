/*
  Forms anyone can send without an account: applying to be a companion, booking care, and asking to be called.
*/
import { personPhotoKey } from "../../../src/data/booking.ts";
import { joinNames } from "../../../src/data/elders.ts";
import { hashPassword, IN_SUPABASE, weakPassword } from "../../auth/passwords.ts";
import { Failure } from "../../lib/errors.ts";
import { limit, send } from "../../lib/http.ts";
import { text } from "../../lib/input.ts";
import { addBooking, readBooking } from "../../services/booking.ts";
import { readIdPhotos } from "../../services/idPhotos.ts";
import { sendMail } from "../../services/mail.ts";
import { addApplication, freeUsername, readApplication } from "../../services/recruitment.ts";
import type { App } from "../app.ts";
import type { Routes } from "../request.ts";

export function publicRoutes({ store, mail, auth, nowOf, authIdOf, siteOf, signIn }: App): Routes {
  return {
    "/apply": async ({ res, from, input }) => {
      limit(`apply:${from}`, 10);
      const now = await nowOf(null);
      const data = readApplication(input, now);
      const interview = text(input.interview, 16, "Choose a time for your interview.");
      const photos = readIdPhotos({ companion: input.nidPhoto }, { companion: "your" });
      const ref = await store.transaction(() => addApplication(store, now, data, interview, photos));
      void sendMail(
        mail,
        data.email,
        `Your Shongeachi application ${ref}`,
        `Thank you for applying to be a Shongeachi companion, ${data.name}.

Your interview: ${interview.replace("T", " at ")} (Dhaka time), at our office. Bring your national ID card and any certificates.

We have received your information. The admin will get back to you in a couple of days, after the interview and the checks.

Your reference: ${ref}. To change the time, reply to this email or call the desk.`,
      );
      return send(res, 200, { ref, interview });
    },

    "/book": async ({ req, res, from, input }) => {
      limit(`book:${from}`, 10);
      const now = await nowOf(null);
      const data = readBooking(input, now);
      const photos = readIdPhotos(input.idPhotos, {
        owner: "your",
        ...Object.fromEntries(data.people.map((p, i) => [personPhotoKey(i), `your ${p.relation.toLowerCase()}'s`])),
      });
      const password = typeof input.password === "string" ? input.password : "";
      const weak = weakPassword(password, data.owner.email);
      if (weak) throw new Failure(400, weak);
      const hash = auth ? IN_SUPABASE : await hashPassword(password);
      const { userId, ref } = await store.transaction(async () => {
        if (await store.one("SELECT 1 FROM users WHERE contact = ?", data.owner.email))
          throw new Failure(409, "This email already has an account. Sign in first, or use another email.");
        const id = `u-${crypto.randomUUID().slice(0, 8)}`;
        await store.run(
          "INSERT INTO users (id, name, contact, role, title, username, password_hash) VALUES (?,?,?,'owner',?,?,?)",
          id,
          data.owner.name,
          data.owner.email,
          `${data.owner.relation}, family owner`,
          await freeUsername(store, data.owner.name),
          hash,
        );
        return { userId: id, ref: await addBooking(store, now, id, data, photos) };
      });
      if (auth)
        try {
          await auth.setPassword(await authIdOf({ id: userId, contact: data.owner.email }), password);
        } catch (error) {
          // The booking stands. Without a password they sign in with "Email me a code" and choose one.
          console.error("[book]", (error as Error).message);
          await store.run("UPDATE users SET password_hash = NULL WHERE id = ?", userId);
        }
      void sendMail(
        mail,
        data.owner.email,
        `Your Shongeachi booking ${ref}`,
        `Thank you, ${data.owner.name}. We have your booking ${ref} for ${joinNames(data.people.map((p) => p.name))}.

We have received your information. The admin will get back to you in a couple of days. Once your booking is approved, you choose a care manager near your parents, and the office sets a time to meet them and the first visit.

You can follow it when you sign in: ${siteOf(req)}/#/signin`,
      );
      // The new account is signed in, to follow the booking.
      return signIn(req, res, userId);
    },

    "/leads": async ({ res, from, input }) => {
      limit(`lead:${from}`, 5);
      const email = text(input.email, 120, "Enter an email address like name@example.com.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Failure(400, "Enter an email address like name@example.com.");
      const lead = {
        at: await nowOf(null),
        name: text(input.name, 80, "Enter your name."),
        email,
        city: text(input.city, 40),
        who: text(input.who, 40),
        area: text(input.area, 80, "Enter the area your parents live in."),
        plan: text(input.plan, 20),
        notes: text(input.notes, 1000),
      };
      await store.run("INSERT INTO leads (data) VALUES (?)", JSON.stringify(lead));
      return send(res, 200, { sent: true });
    },
  };
}
