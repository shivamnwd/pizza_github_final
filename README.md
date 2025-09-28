# 🍕 Pizza Ordering System

A complete pizza ordering system with frontend and backend, including an admin panel for order management.

## Features

### Customer Features
- 🍕 Beautiful pizza menu with images
- 🛒 Add to cart functionality
- 📱 Order online with customer details
- 💳 Real-time price calculation
- 📋 Order confirmation with unique ID

### Admin Features
- 📊 Order management dashboard
- 📈 Real-time statistics
- 🔄 Order status updates (Pending → Confirmed → Preparing → Ready → Delivered)
- 🗑️ Order deletion
- 🔍 Filter orders by status
- 📱 Mobile responsive design

## Installation & Setup

### Prerequisites
- Node.js (v14 or higher)
- npm (Node Package Manager)

### Steps

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Start the Server**
   ```bash
   npm start
   ```
   
   Or for development with auto-restart:
   ```bash
   npm run dev
   ```

3. **Access the Application**
   - **Main Website**: http://localhost:3000
   - **Admin Panel**: http://localhost:3000/admin

## How to Use

### For Customers
1. Open http://localhost:3000
2. Browse the pizza menu
3. Add items to cart
4. Click "Order Online" or fill the cart form
5. Enter your details (Name, Phone, Address)
6. Place order and get confirmation

### For Admin
1. Open http://localhost:3000/admin
2. View all orders in real-time
3. Update order status as needed:
   - **Pending**: New orders
   - **Confirmed**: Orders confirmed by admin
   - **Preparing**: Pizza being prepared
   - **Ready**: Order ready for delivery
   - **Delivered**: Order completed
   - **Cancelled**: Order cancelled
4. Delete orders if needed
5. Filter orders by status
6. View statistics and revenue

## API Endpoints

### Orders
- `GET /api/orders` - Get all orders
- `GET /api/orders/:id` - Get specific order
- `POST /api/orders` - Create new order
- `PUT /api/orders/:id/status` - Update order status
- `DELETE /api/orders/:id` - Delete order

### Pages
- `GET /` - Main pizza website
- `GET /admin` - Admin panel

## Database

The system uses SQLite database (`pizza_orders.db`) to store:
- Order details
- Customer information
- Order items
- Order status
- Timestamps

## File Structure

```
pizza_frontend_final/
├── pizza1.html          # Main pizza website
├── admin.html           # Admin panel
├── server.js            # Backend server
├── package.json         # Dependencies
├── pizza_orders.db      # SQLite database (created automatically)
├── Pizza photo/         # Pizza images
├── pizza video/         # Video files
└── pizza menu/          # Menu images
```

## Technologies Used

### Frontend
- HTML5
- CSS3 (with gradients and animations)
- JavaScript (ES6+)
- Responsive design

### Backend
- Node.js
- Express.js
- SQLite3
- CORS support

### Features
- Real-time order updates
- Mobile responsive
- Modern UI/UX
- Order management
- Statistics dashboard

## Development

To modify the system:

1. **Frontend**: Edit `pizza1.html` for customer interface
2. **Admin Panel**: Edit `admin.html` for admin interface
3. **Backend**: Edit `server.js` for API changes
4. **Database**: SQLite database is automatically created

## Support

For any issues or questions, please check the console logs or contact the development team.

---

**Made with ❤️ for Pizza Lovers!**
