# Larkwell Helpdesk Support Handbook

Larkwell Helpdesk is a fictional shared inbox for customer support teams. This
handbook describes how customers set up a workspace, invite teammates, manage
billing, and get help. The policies below apply to workspaces using the
standard plans.

## Plans and trial

New workspaces get a 21-day trial of the Team plan. The trial starts when the
owner creates the workspace, whether or not the team connects an inbox that
day. A credit card is optional during the trial. When the trial ends, owners
can still sign in and select a plan, but teammates cannot send replies and the
workspace stops importing new emails until a subscription starts.

The Starter plan includes three active seats and one shared inbox. The Team
plan includes ten active seats and three shared inboxes. A seat is used by an
owner, admin, or agent with an active membership. A pending invitation starts
using a seat when the recipient accepts it. Removing a teammate frees a seat
immediately.

## Roles and invitations

Owners manage billing, transfer ownership, and close the workspace. Admins
connect inboxes, invite teammates, and assign roles other than owner. Agents
can respond to messages, add private notes, and change ticket status. Agents
need an admin to change the workspace's inbox connections.

Invitation links expire after 48 hours. An admin or owner can open **Settings
→ People → Pending invitations** and select **Send again** to issue a fresh
link. Accepting an invitation requires signing in with the email address that
received it. If the invitation went to the wrong address, cancel it and send
a new invitation to the correct address.

## Connecting a shared inbox

To add an inbox, an admin opens **Settings → Inboxes → Add inbox**. Larkwell
generates a forwarding address. The admin sets up forwarding from the support
mailbox to that address and sends a test message from an external account.
When the test message arrives in Larkwell, the inbox status changes from
Pending to Connected.

Larkwell imports email delivered after forwarding is enabled. Messages that
were already sitting in the mailbox do not appear automatically. If replies
arrive in the original mailbox but fail to show up in Larkwell, verify that
forwarding still points to the address shown in the inbox settings. A connected
inbox can show a delayed status for up to five minutes during a mail provider
interruption.

## Tickets and private notes

New messages create Open tickets. Agents can set a ticket to Waiting when they
need a customer response, or Resolved when the work is complete. A customer
reply reopens a Waiting ticket. A customer reply to a Resolved ticket creates
a new ticket and adds a reference to the previous conversation.

A private note is visible to people with access to the ticket and does not
send an email to the customer. Use private notes for handoffs, investigation
details, and internal decisions. The public reply field sends a message to the
customer when the agent selects **Send reply**.

## Billing, cancellation, and refunds

Workspace owners can view invoices under **Settings → Billing → Invoices**.
Invoices appear as PDFs after a payment succeeds. The billing email can differ
from the owner's sign-in email. Changing the billing email updates the
recipient for future invoices.

Canceling a paid plan stops the next renewal. The workspace remains active
through the end of its current paid period. A first subscription payment can
be refunded when requested within 14 calendar days of the charge. Renewal
payments qualify for review only if the same invoice was charged twice.
Include the invoice number when submitting a billing request.

## Deleted tickets and exports

Deleting a ticket moves it to the trash for 7 calendar days. An admin can
restore it from **Settings → Trash** during that period. After the window
closes, neither workspace staff nor Larkwell support can restore individual
ticket contents.

A workspace owner can request a CSV export under **Settings → Data → Create
export**. The export includes ticket IDs, subjects, statuses, assignees, and
timestamps. Message bodies and attachments are excluded. A link is emailed to
the owner when the export is ready, and the download link expires after 72
hours. Plan cancellation does not change the link's expiration time.

## Support hours and outages

Standard support hours are Monday to Friday, 09:00 to 17:00 UTC. The target
for a first reply is one business day. This is a response target. Resolution
time depends on the issue and whether the support team needs more information.

If incoming email stops across every connected inbox, open a support request
with the subject **Mail delivery outage**. Include the workspace name, the
affected addresses, and the approximate time the issue began in UTC. If the
problem affects only one inbox, first check forwarding and send an external
test message. Attachments with account credentials should be removed from any
support request.
