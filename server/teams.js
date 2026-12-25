// Fictional teams, so generated commentary is never about a real person.
const team = (name, short, players) => ({
  name,
  short,
  players,
  bowlers: players.slice(5), // numbers 6 to 11 bowl
});

export const TEAMS = [
  team('Mumbai Monsoon', 'MUM', ['Arjun Salvi', 'Kabir Rane', 'Dev Khanolkar', 'Rohan Bhosle', 'Ishaan Tare', 'Neel Gawde', 'Yash Pednekar', 'Omkar Sathe', 'Vivaan Kelkar', 'Parth Dalvi', 'Samar Naik']),
  team('Chennai Comets', 'CHE', ['Karthik Velan', 'Surya Raman', 'Aditya Mani', 'Pranav Selvan', 'Naveen Kumaran', 'Hari Prakash', 'Ashwath Bala', 'Dinesh Mohan', 'Vignesh Arul', 'Gokul Nathan', 'Tarun Sekar']),
  team('Delhi Dynamos', 'DEL', ['Kunal Sehrawat', 'Aarav Malhotra', 'Nikhil Dagar', 'Rishi Tanwar', 'Mohit Chawla', 'Lakshay Gill', 'Varun Bedi', 'Sahil Arora', 'Jatin Rawat', 'Ankit Solanki', 'Manav Luthra']),
  team('Kolkata Kites', 'KOL', ['Anirban Sen', 'Sourish Dutta', 'Rik Banerjee', 'Debjit Pal', 'Ayan Mitra', 'Subho Ghosh', 'Writam Das', 'Arko Basu', 'Joydeep Saha', 'Pritam Kundu', 'Tanmoy Roy']),
];
