import { expect, test } from "@playwright/test";

const CSV = `company,contact_name,email,phone,country,consent_basis,source,role,linkedin_url,company_size
Acme Realty,Ravi Iyer,ravi@acmerealty.in,,IN,b2b_legitimate_interest,Company site,Founder,https://www.linkedin.com/in/ravi-iyer,40
Palm Clinic,Sara Ali,sara@palmclinic.ae,,AE,opt_in,Website form,Practice Manager,,
Friend Co,Neha Shah,neha@friendco.in,,IN,opt_in,x,CEO,,
Broken Row,,not-an-email,,US,,,,,
`;

test("exclude, import, approve, copy and mark sent by hand", async ({ page }) => {
  // 1. Exclusion list: a company from the founder's network.
  await page.goto("/exclusions");
  await page.getByLabel("Kind").selectOption("company");
  await page.getByLabel("Value").fill("Friend Co Pvt Ltd");
  await page.getByRole("button", { name: "Add to exclusion list" }).click();
  await expect(page.getByRole("status")).toContainText('Excluded company "Friend Co Pvt Ltd"');
  await expect(page.getByRole("table", { name: "Exclusions" })).toContainText("Friend Co Pvt Ltd");

  // 2. Import: 2 imported, 1 excluded, 1 with per-row errors.
  await page.goto("/import");
  await page.getByLabel("CSV text").fill(CSV);
  await page.getByRole("button", { name: "Import" }).click();
  const result = page.getByTestId("import-result");
  await expect(result).toContainText("Imported 2");
  await expect(result).toContainText("1 with errors");
  await expect(result).toContainText("1 excluded");
  const errors = page.getByRole("table", { name: "Rows with errors" });
  await expect(errors).toContainText("5");
  await expect(errors).toContainText("contact_name is required");
  await expect(errors).toContainText("country must be IN or AE");
  await expect(result).toContainText('Line 4: Company "Friend Co Pvt Ltd" is on the exclusion list');

  // 3. Queue: highest score first, with reasons; the excluded lead never appears.
  await page.goto("/");
  const cards = page.getByTestId("lead-card");
  await expect(cards).toHaveCount(2);
  await expect(page.getByText("Neha Shah")).toHaveCount(0);
  const ravi = page.getByRole("article", { name: "Ravi Iyer, Acme Realty" });
  await expect(ravi).toContainText("ICP 100/100");
  await expect(ravi.getByRole("list", { name: "Why this score" })).toContainText('"Founder" is a decision maker');
  await expect(cards.first()).toContainText("Ravi Iyer");

  // 4. Edit the drafted note, save, approve.
  const note = ravi.getByLabel("Connection note");
  await expect(note).toHaveValue(/^Hi Ravi,/);
  const saveNote = ravi.getByRole("button", { name: "Save note" });
  // Typing before React hydrates the card is lost on hydration; wait for it.
  await expect(ravi).toHaveAttribute("data-hydrated", "true");
  await note.fill("Hi Ravi, I'm building AXXESS for brokerages in India. Happy to connect.");
  await saveNote.click();
  await expect(ravi.getByRole("status")).toHaveText("Note saved");
  await ravi.getByRole("button", { name: "Approve" }).click();
  await expect(ravi).toHaveCount(0); // moved out of "To review"

  // 5. Approved tab: copy note + profile link, then mark sent by hand.
  await page.getByRole("link", { name: /Approved, not sent \(1\)/ }).click();
  const approved = page.getByRole("article", { name: "Ravi Iyer, Acme Realty" });
  await expect(approved.getByTestId("lead-status")).toHaveText("approved");
  await approved.getByRole("button", { name: "Copy note + profile link" }).click();
  await expect(approved.getByRole("status")).toHaveText("Copied the note and the profile link");
  // Windows clipboards hand text back with CRLF line endings.
  const clip = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
  expect(clip).toBe(
    "Hi Ravi, I'm building AXXESS for brokerages in India. Happy to connect.\n\nhttps://www.linkedin.com/in/ravi-iyer",
  );
  await approved.getByRole("button", { name: "Mark sent by hand" }).click();
  await expect(approved).toHaveCount(0);

  // 6. Sent tab shows the timestamp; the note is read-only.
  await page.getByRole("link", { name: /Sent by hand \(1\)/ }).click();
  const sent = page.getByRole("article", { name: "Ravi Iyer, Acme Realty" });
  await expect(sent.getByTestId("lead-status")).toHaveText("sent");
  await expect(sent.getByTestId("sent-at")).toContainText("Sent by hand");
  await expect(sent.getByLabel("Connection note")).toHaveAttribute("readonly", "");
  await expect(sent.getByRole("button")).toHaveCount(0);
});

test("an exclusion added after import blocks approval", async ({ page }) => {
  await page.goto("/import");
  await page
    .getByLabel("CSV text")
    .fill("company,contact_name,email,country\nLate Friend Realty,Kabir Rao,kabir@latefriend.in,IN\n");
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByTestId("import-result")).toContainText("Imported 1");

  await page.goto("/exclusions");
  await page.getByLabel("Kind").selectOption("domain");
  await page.getByLabel("Value").fill("latefriend.in");
  await page.getByRole("button", { name: "Add to exclusion list" }).click();
  await expect(page.getByRole("status")).toContainText("1 lead(s) in the queue moved to excluded");

  await page.goto("/?status=excluded");
  const card = page.getByRole("article", { name: "Kabir Rao, Late Friend Realty" });
  await expect(card).toContainText('Domain "latefriend.in" is on the exclusion list');
  await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
});
