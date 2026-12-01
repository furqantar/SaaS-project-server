import Sale from "../models/sale.models.js";
import SaleItem from "../models/saleItem.models.js";
import Product from "../models/product.models.js";
import Customer from "../models/customer.models.js";

// =======================
// CREATE SALE (checkout)
// =======================
// body: {
//   customer: "id" (optional — walk-in ke liye khali chhod do),
//   extra_discount: 0 (optional),
//   payment_method: "cash",
//   items: [{ product: "id", quantity: 2 }, ...]
// }
export const createSale = async (req, res) => {
    try {
        const { customer, extra_discount, payment_method, items } = req.body;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "At least one item is required"
            });
        }

        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        // Agar customer diya hai to check karo isi company ka hai
        if (customer) {
            const validCustomer = await Customer.findOne({
                _id: customer,
                company: req.user.company
            });
            if (!validCustomer) {
                return res.status(404).json({
                    success: false,
                    message: "Customer not found in your company"
                });
            }
        }

        let total_amount = 0;
        const validatedItems = [];

        for (const item of items) {
            const { product, quantity } = item;

            if (!product || !quantity) {
                return res.status(400).json({
                    success: false,
                    message: "Each item needs product and quantity"
                });
            }

            const validProduct = await Product.findOne({
                _id: product,
                company: req.user.company,
                isActive: true
            });

            if (!validProduct) {
                return res.status(404).json({
                    success: false,
                    message: `Product not found: ${product}`
                });
            }

            // Stock check — itna maal hai bhi ya nahi
            if (validProduct.stock_quantity < quantity) {
                return res.status(400).json({
                    success: false,
                    message: `Not enough stock for ${validProduct.product_name}. Available: ${validProduct.stock_quantity}`
                });
            }

            // final_price product ka virtual field hai (original_price - discount_percentage)
            const unit_price = validProduct.final_price;
            const subtotal = unit_price * quantity;
            total_amount += subtotal;

            validatedItems.push({ product: validProduct, quantity, unit_price, subtotal });
        }

        const finalExtraDiscount = extra_discount || 0;
        const final_amount = total_amount - finalExtraDiscount;

        if (final_amount < 0) {
            return res.status(400).json({
                success: false,
                message: "Discount cannot be greater than total amount"
            });
        }

        // Sale (header) banao
        const sale = await Sale.create({
            customer: customer || undefined,
            total_amount,
            extra_discount: finalExtraDiscount,
            final_amount,
            payment_method: payment_method || "cash",
            company: req.user.company,
            soldBy: req.user.id
        });

        // SaleItems banao
        const saleItems = await SaleItem.insertMany(
            validatedItems.map(item => ({
                sale: sale._id,
                product: item.product._id,
                quantity: item.quantity,
                unit_price: item.unit_price,
                subtotal: item.subtotal,
                company: req.user.company
            }))
        );

        // Stock turant kam karo (Purchase ke ulta — yahan turant hota hai, "pending" state nahi)
        for (const item of validatedItems) {
            await Product.findByIdAndUpdate(item.product._id, {
                $inc: { stock_quantity: -item.quantity }
            });
        }

        return res.status(201).json({
            success: true,
            message: "Sale completed successfully",
            sale,
            items: saleItems
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET ALL SALES
// =======================
export const getSales = async (req, res) => {
    try {
        const sales = await Sale.find({
            company: req.user.company
        })
            .populate("customer", "customer_name phone")
            .populate("soldBy", "name")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: sales.length,
            sales
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET SINGLE SALE (with items — receipt jaisa)
// =======================
export const getSaleById = async (req, res) => {
    try {
        const sale = await Sale.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("customer", "customer_name phone")
            .populate("soldBy", "name");

        if (!sale) {
            return res.status(404).json({
                success: false,
                message: "Sale not found"
            });
        }

        const items = await SaleItem.find({ sale: sale._id })
            .populate("product", "product_name sku");

        return res.status(200).json({
            success: true,
            sale,
            items
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// CANCEL SALE (stock wapis add hota hai)
// =======================
export const cancelSale = async (req, res) => {
    try {
        const sale = await Sale.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!sale) {
            return res.status(404).json({
                success: false,
                message: "Sale not found"
            });
        }

        if (sale.status === "cancelled") {
            return res.status(400).json({
                success: false,
                message: "This sale is already cancelled"
            });
        }

        // Stock wapis add karo
        const items = await SaleItem.find({ sale: sale._id });
        for (const item of items) {
            await Product.findByIdAndUpdate(item.product, {
                $inc: { stock_quantity: item.quantity }
            });
        }

        sale.status = "cancelled";
        await sale.save();

        return res.status(200).json({
            success: true,
            message: "Sale cancelled — stock restored",
            sale
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};