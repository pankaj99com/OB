"""Narration script for the Office BOX journeys walkthrough.

Each scene: id, chapter label, narration (Indian-English, male voice), visuals.
Visual kinds: ("desk", file) full-screen app screenshot, ("phone", file) phone mockup,
("phones", [f1, f2]) two phones, ("clip", (video, start, end)) kitchen video segment, ("title", text).
"""

SCENES = [
    ("intro", "Welcome", "Namaste, and welcome to Office BOX. Eat right for your report, and live light, every day. "
     "In the next few minutes, I will walk you through how every journey works. For the member, the dietician, the kitchen, "
     "the delivery partner, and the admin team.", [("title", "intro")]),

    ("signup", "Member journey · 1 Sign up", "Let us start with the member. Signing up takes under a minute. "
     "You enter your name, phone and office address, choose veg or non-veg, and tick your health conditions, like diabetes or cholesterol. "
     "You also mention any allergies. Before the account is created, we take clear consent to use your health data, "
     "and we remind you that this is dietary support, not a replacement for your doctor.", [("desk", "01_login"), ("desk", "02_register")]),

    ("home", "Member journey · 2 Home", "This is the member home screen. Rahul is on the Dietician Monthly Plan for blood sugar. "
     "He can see today's lunch, the box I.D. it will come in, and exactly where it is right now. "
     "Every member gets two complimentary lunch boxes, tagged A and B, with their own member I.D. "
     "Below that, his latest health markers and his dietician's advice are always one tap away.", [("desk", "03_member_home"), ("phone", "m01_member_home")]),

    ("health", "Member journey · 3 Health portal", "In the health portal, Rahul uploads his lab reports as a P.D.F. or a photo. "
     "The system checks that the file is genuine, so a fake or harmful file is simply rejected. "
     "His dietician reviews each report, and his HbA1c, fasting sugar and L.D.L. trends are shown as simple charts. "
     "You can see his HbA1c coming down nicely, month on month.", [("desk", "04_health")]),

    ("menu", "Member journey · 4 Menu & rules", "Next, the menu. Every dish is tagged by a registered dietician. "
     "Rahul sees only what is safe for his plan. If he tries to order something outside his plan, "
     "like a non-veg dish when he is vegetarian, the app politely blocks it and tells him why. "
     "Allergies are checked against every single dish.", [("desk", "05_menu_plan"), ("desk", "06_menu_locked"), ("desk", "07_menu_blocked_toast")]),

    ("chat", "Member journey · 5 Dietician chat", "And whenever he has a question, he can chat securely with his own dedicated dietician, right inside the app.",
     [("desk", "08_chat")]),

    ("paymeal", "Payments · Pay per meal", "Now, payments. Arjun prefers to pay per meal. Prices range from four hundred to six hundred rupees, "
     "including G.S.T., depending on the dish. He picks a meal, taps pay and book, and pays by U.P.I., card, or net banking, "
     "through Razorpay. Only after payment is confirmed does the order go to the kitchen.",
     [("desk", "09_arjun_menu_prices"), ("desk", "10_checkout")]),

    ("subscribe", "Payments · Monthly plan", "If he wants the dietician to plan everything, he can subscribe. "
     "The Dietician Monthly Plan is eleven thousand, nine hundred and ninety nine rupees, and covers the entire month, "
     "twenty six lunches, Monday to Saturday. The Hybrid plan adds unlimited swaps. "
     "The moment payment goes through, the full month is scheduled automatically, and a proper G.S.T. receipt is generated.",
     [("desk", "11_plans"), ("desk", "12_sub_checkout"), ("desk", "13_subscribed"), ("desk", "14_receipt")]),

    ("dietician", "Dietician journey", "Now let us look at the dietician's side. Dietician Priya sees only the members assigned to her, "
     "with their latest markers and any new reports waiting for review. "
     "She opens Rahul's record, reviews his report, and sends a recommendation. Rahul gets it instantly, on SMS and WhatsApp.",
     [("desk", "15_diet_members"), ("desk", "16_diet_member_health")]),

    ("rules", "Dietician journey · Menu rules", "She can also approve or block any dish for a particular member, and move him to a different category. "
     "Every change is recorded in the audit trail, with the old value and the new value.",
     [("desk", "17_diet_rules")]),

    ("privacy", "Dietician journey · Privacy", "Privacy is strict. If a dietician from another team tries to open Rahul's record, "
     "access is denied, and the attempt itself is logged for the admin.", [("desk", "18_diet_denied")]),

    ("kitchen", "Kitchen journey · Batches", "Now, into the kitchen. Every morning, the kitchen lead sees all of today's boxes, grouped by dish, "
     "with allergy warnings in red. He starts a cooking batch with the chef's name and the ingredient lot. "
     "At that moment, every member in that batch gets a message saying, your meal is being cooked now.",
     [("desk", "19_kitchen_batches"), ("desk", "20_start_batch")]),

    ("video", "Kitchen journey · Cooked on camera", "And here is the special part. Every batch is cooked on camera. "
     "The member can watch the exact video of the batch his meal came from. The chef cooks with hairnet, mask and gloves, "
     "portions are weighed, and the I.D. label with the member's box number is printed and stuck on the lid.",
     [("clip", ("B-1219-03.mp4", 3.5, 22.0))]),

    ("qa", "Kitchen journey · QA sign-off", "Before packing, the kitchen does a Q.A. sign off. The core temperature must be at least seventy five degrees, "
     "and the portion is weighed. If the food is not hot enough, the app does not allow it to move forward.",
     [("desk", "21_qa")]),

    ("scan", "Kitchen journey · Correct box", "Now, the most important check. Packing the correct box. "
     "Each box is scanned using the Q.R. code on its orange I.D. label. If someone picks up the wrong box, "
     "the screen turns red, says exactly whose box it is, and blocks it. Only when the I.D. matches, does it turn green and get packed.",
     [("desk", "22_scan_list"), ("desk", "23_scan_wrong"), ("desk", "24_scan_ok")]),

    ("scanclip", "Kitchen journey · Wrong box caught", "You can see the same check in the kitchen video. A wrong box is scanned, rejected, "
     "and set aside. Then the correct box is scanned, and only that one goes into the delivery bag.",
     [("clip", ("B-1219-04.mp4", 23.2, 31.5))]),

    ("dispatch", "Kitchen journey · Dispatch & labels", "At dispatch, the box is scanned once more, and handed to a delivery partner. "
     "The system creates a four digit delivery O.T.P., and sends it only to the member. "
     "The kitchen can also print all the Q.R. labels for the day, with allergy warnings, in one click.",
     [("desk", "25_dispatch"), ("desk", "26_labels")]),

    ("track", "Member journey · Live tracking", "Back on Rahul's side. He can see his delivery partner's name, call him directly, "
     "and track him live on the map. His delivery O.T.P. is shown here, and he also gets it on SMS and WhatsApp. "
     "And the full journey of his box, from cooking to Q.A. to each I.D. scan, is right there, along with the kitchen video.",
     [("desk", "27_member_tracking"), ("phone", "m02_member_otp")]),

    ("driver", "Delivery partner journey", "Now the delivery partner app. Suresh goes on duty, which shares his live location with the members. "
     "He sees his deliveries, with address, a call button, and one tap navigation.",
     [("phones", ["m03_driver_list", "m04_driver_onduty"])]),

    ("deliver", "Delivery partner journey · OTP handover", "At the door, he must do two things. Scan the box, and enter the O.T.P. from the member. "
     "Wrong box, or wrong O.T.P., and the delivery is blocked. When both are correct, the delivery is confirmed with time and location, "
     "and Rahul instantly gets a message saying, delivered.",
     [("phones", ["m05_driver_otp", "m06_driver_delivered"]), ("phone", "m07_member_alerts")]),

    ("admin", "Admin journey", "Finally, the admin team. The dashboard shows revenue, active subscriptions, meals today, and wrong boxes caught. "
     "Admin can change plan prices and per dish prices at any time, see every payment with receipts and refunds, "
     "check every SMS and WhatsApp message sent, and review the complete audit trail.",
     [("desk", "28_admin_overview"), ("desk", "29_admin_pricing"), ("desk", "30_admin_payments"), ("desk", "31_admin_messages"), ("desk", "32_admin_audit")]),

    ("outro", "Office BOX", "So that is Office BOX. Upload your report, talk to your dietician, get your own I.D. box, "
     "and a fresh, healthy meal at your door, cooked on camera, and checked at every step. "
     "Thank you for watching. Eat right, and live light.", [("title", "outro")]),
]
